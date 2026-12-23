// Leaderboard for the bradster.ca terminal. A Cloudflare Worker with one D1 database.
//   POST /start   -> { run }             starts the clock; run is a signed start time
//   POST /scores  { run, initials, proof } -> { id, seconds, rank }
//   GET  /scores  -> { scores: [{ id, initials, seconds, day }], total }
// The game runs in the visitor's browser and its answers are public, so this
// discourages junk but cannot prove a score is honest. No IP addresses are stored:
// rate limits use a keyed hash that changes daily and is deleted the next day.

const ORIGINS = ['https://bradster.ca', 'https://www.bradster.ca', 'https://bradrblack.github.io'];
const ROOT_HASH = 'b9049bd8a5ba1f92840bc381b08d15ec7d9b4350aae5329d46636951adbc0f84'; // same as terminal/src/world.js
const TOP = 10, MIN_SECONDS = 15, MAX_DAYS = 30;
const PER_DAY = { start: 100, score: 10 }; // for each visitor
const ALL_SCORES_PER_DAY = 500;
const BLOCKED = new Set('nff shx shp phz gvg snt snp avt xxx frk phg qvx wrj cvf'.split(' ')); // rot13

const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const rot13 = s => s.replace(/[a-z]/g, c => String.fromCharCode(c.charCodeAt(0) + (c < 'n' ? 13 : -13)));
class Refuse extends Error { constructor(status, message) { super(message); this.status = status; } }

let ready = null; // tables and signing key, set up once per instance
async function setUp(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS scores (id INTEGER PRIMARY KEY, run TEXT UNIQUE NOT NULL, initials TEXT NOT NULL, seconds INTEGER NOT NULL, day TEXT NOT NULL)'),
    db.prepare('CREATE INDEX IF NOT EXISTS by_time ON scores (seconds, id)'),
    db.prepare('CREATE TABLE IF NOT EXISTS hits (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who))'),
    db.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)'),
    db.prepare("INSERT OR IGNORE INTO meta VALUES ('key', ?)").bind(hex(crypto.getRandomValues(new Uint8Array(32)))),
  ]);
  const { v } = await db.prepare("SELECT v FROM meta WHERE k = 'key'").first();
  return crypto.subtle.importKey('raw', enc.encode(v), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}
const sign = async (key, text) => hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));

async function count(db, day, who, limit) {
  const { n } = await db.prepare('INSERT INTO hits VALUES (?, ?, 1) ON CONFLICT (day, who) DO UPDATE SET n = n + 1 RETURNING n').bind(day, who).first();
  if (n > limit) throw new Refuse(429, 'Too many tries today. Come back tomorrow.');
}

async function handle(req, env) {
  const db = env.DB, route = `${req.method} ${new URL(req.url).pathname}`;
  if (!['POST /start', 'POST /scores', 'GET /scores'].includes(route)) throw new Refuse(404, 'Not found');
  const key = await (ready ??= setUp(db).catch(e => { ready = null; throw e; }));
  const now = Date.now(), day = new Date(now).toISOString().slice(0, 10);

  if (route === 'GET /scores') {
    const [top, all] = await db.batch([
      db.prepare('SELECT id, initials, seconds, day FROM scores ORDER BY seconds, id LIMIT ?').bind(TOP),
      db.prepare('SELECT COUNT(*) AS n FROM scores')]);
    return { scores: top.results, total: all.results[0].n };
  }
  const who = (await sign(key, `${day} ${req.headers.get('cf-connecting-ip') || ''}`)).slice(0, 24);

  if (route === 'POST /start') {
    await count(db, day, 'start:' + who, PER_DAY.start);
    const body = `${now}.${hex(crypto.getRandomValues(new Uint8Array(8)))}`;
    return { run: `${body}.${await sign(key, body)}` };
  }

  const text = await req.text();
  if (text.length > 1000) throw new Refuse(413, 'Too long');
  let b; try { b = JSON.parse(text); } catch { throw new Refuse(400, 'Bad request'); }
  const initials = String(b?.initials ?? '').toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(initials)) throw new Refuse(400, 'Use one to three letters.');
  if (BLOCKED.has(rot13(initials.toLowerCase()))) throw new Refuse(400, 'Pick different initials.');
  const [start, nonce, sig] = String(b.run ?? '').split('.');
  if (!sig || sig !== await sign(key, `${start}.${nonce}`)) throw new Refuse(400, 'That run is not valid.');
  if (hex(await crypto.subtle.digest('SHA-256', enc.encode(String(b.proof ?? '')))) !== ROOT_HASH) throw new Refuse(403, 'That run is not finished.');
  const seconds = Math.round((now - Number(start)) / 1000);
  if (seconds < MIN_SECONDS) throw new Refuse(400, 'Nobody is that fast.');
  if (seconds > MAX_DAYS * 86400) throw new Refuse(400, 'That run is too old.');
  await count(db, day, 'score:' + who, PER_DAY.score);
  await count(db, day, 'score:all', ALL_SCORES_PER_DAY);
  const row = await db.prepare('INSERT INTO scores (run, initials, seconds, day) VALUES (?, ?, ?, ?) ON CONFLICT (run) DO NOTHING RETURNING id').bind(nonce, initials, seconds, day).first();
  if (!row) throw new Refuse(409, 'That run is already on the board.');
  const [rank] = await db.batch([
    db.prepare('SELECT COUNT(*) AS n FROM scores WHERE seconds < ?1 OR (seconds = ?1 AND id <= ?2)').bind(seconds, row.id),
    db.prepare('DELETE FROM hits WHERE day < ?').bind(day)]);
  return { id: row.id, seconds, rank: rank.results[0].n };
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin') || '';
    const allowed = ORIGINS.includes(origin) || env.DEV && /^http:\/\/localhost(:\d+)?$/.test(origin);
    const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Origin',
      ...(allowed && { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' }) };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    try {
      if (req.method === 'POST' && !allowed) throw new Refuse(403, 'Not from here');
      return new Response(JSON.stringify(await handle(req, env)), { headers });
    } catch (e) {
      if (!(e instanceof Refuse)) console.error(e);
      return new Response(JSON.stringify({ error: e instanceof Refuse ? e.message : 'The leaderboard is having trouble.' }), { status: e.status || 500, headers });
    }
  },
};
