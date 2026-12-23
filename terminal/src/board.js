// Talks to the leaderboard Worker (see /leaderboard). The address comes from
// <meta name="leaderboard">: empty means off, "demo" keeps sample scores in the page.
const url = (document.querySelector('meta[name=leaderboard]')?.content || '').trim().replace(/\/$/, '');
const demo = url === 'demo', KEY = 'bradster-run', NEED = ['elf', 'sysop', 'root'];
export const on = !!url;

let run = null; // { token, got: [accounts unlocked on this run] }
try { const r = JSON.parse(localStorage.getItem(KEY)); if (typeof r?.token === 'string' && Array.isArray(r.got)) run = r; } catch { /* no storage */ }
const keep = () => { try { run ? localStorage.setItem(KEY, JSON.stringify(run)) : localStorage.removeItem(KEY); } catch { /* no storage */ } };

let sample = demo ? [['ELF', 412], ['ADA', 655], ['BOB', 1290], ['ZOE', 5400]].map(([initials, seconds], i) => ({ id: i + 1, initials, seconds, day: '2026-12-2' + i })) : [];
async function call(method, path, body) {
  if (demo) {
    if (path === '/start') return { run: String(Date.now()) };
    if (method === 'GET') return { scores: sample.slice(0, 10), total: sample.length };
    const row = { id: 100 + sample.length, initials: body.initials, seconds: Math.round((Date.now() - Number(body.run)) / 1000), day: new Date().toISOString().slice(0, 10) };
    sample.push(row); sample.sort((a, b) => a.seconds - b.seconds); return { id: row.id, seconds: row.seconds, rank: sample.indexOf(row) + 1 };
  }
  let r;
  try { r = await fetch(url + path, { method, signal: AbortSignal.timeout(8000), ...(body && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) }); }
  catch { throw new Error('The leaderboard is not answering.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(String(j.error || 'The leaderboard is having trouble.').replace(/[^\x20-\x7e]/g, '')), { status: r.status });
  return j;
}

// The clock starts at the first guest login and is not restarted by leaving and coming back.
export async function begin() { if (!on || run) return; try { run = { token: (await call('POST', '/start')).run, got: [] }; keep(); } catch { /* play on without a clock */ } }
export function unlocked(user) { if (run && NEED.includes(user) && !run.got.includes(user)) { run.got.push(user); keep(); } }
export const finished = () => !!run && NEED.every(u => run.got.includes(u));
export function drop() { run = null; keep(); }
export async function submit(initials, proof) {
  try { const r = await call('POST', '/scores', { run: run.token, initials, proof }); drop(); return r; }
  catch (e) { if (e.status === 409 || /not valid|too old/.test(e.message)) { drop(); e.final = true; } throw e; }
}

const time = s => { s = Math.max(0, Math.round(Number(s) || 0)); const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s % 60).padStart(2, '0')}s`; };
export async function table(mine) {
  const { scores, total } = await call('GET', '/scores');
  let t = `\n\x1b[1;33m  FASTEST TO ROOT\x1b[0m${demo ? '  (sample scores)' : ''}\n\n`;
  if (!scores.length) return t + '  Nobody yet. The top spot is yours to take.\n\n';
  scores.forEach((s, i) => { const row = `${String(i + 1).padStart(3)}. ${String(s.initials).replace(/[^A-Z]/g, '').slice(0, 3).padEnd(3)}  ${time(s.seconds).padStart(8)}  ${String(s.day).replace(/[^\d-]/g, '')}`;
    t += s.id === mine?.id ? `\x1b[1;32m${row}  <- you\x1b[0m\n` : row + '\n'; });
  if (mine && mine.rank > scores.length) t += `\x1b[1;32m${String(Number(mine.rank)).padStart(3)}. you  ${time(mine.seconds).padStart(8)}\x1b[0m\n`;
  return t + (total > scores.length ? `\n  ${Number(total)} people have made it.\n\n` : '\n');
}
