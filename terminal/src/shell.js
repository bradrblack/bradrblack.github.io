// A login session on the pretend machine: users, permissions and state around just-bash.
import { Bash, InMemoryFs, defineCommand, getCommandNames } from '../node_modules/just-bash/dist/bundle/browser.js';
import { USERS, HINTS, FORTUNES, buildWorld, rot13, pick, stamp } from './world.js';

const SKIP = new Set(['gzip', 'gunzip', 'zcat', 'html-to-markdown']); // need Node
const norm = p => { const o = []; for (const s of p.split('/')) if (s === '..') o.pop(); else if (s && s !== '.') o.push(s); return '/' + o.join('/'); };
const abs = (cwd, p) => norm(p.startsWith('/') ? p : cwd + '/' + p);
const up = p => p.slice(0, p.lastIndexOf('/')) || '/';
const ok = (stdout = '') => ({ stdout, stderr: '', exitCode: 0 });
const fail = (stderr, exitCode = 1) => ({ stdout: '', stderr: stderr + '\n', exitCode });

export async function checkPassword(user, pw) {
  const u = USERS[user];
  if (!u) return false;
  if (!u.hash) return true;
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pw.trim()));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('') === u.hash;
}

export class Session {
  constructor(user, now = new Date()) {
    this.cols = 80; this.stack = []; this.history = []; this.hintAt = {};
    this.owner = new Map(); this.denied = new Set(); this.deniedDirs = new Set();
    this.booted = now.getTime() - (37 * 24 + 5) * 3600e3;
    this.setUser('root');
    const raw = this.raw = new InMemoryFs();
    const old = new Date(now.getTime() - 3 * 86400e3);
    this.ready = (async () => {
      for (const [p, [owner, mode, content]] of Object.entries(buildWorld(now))) {
        if (content === undefined) await raw.mkdir(p, { recursive: true }); else await raw.writeFile(p, content);
        await raw.chmod(p, mode); this.owner.set(p, owner);
      }
      for (const p of this.owner.keys()) await raw.utimes(p, old, p === '/var/log/auth.log' ? now : old);
      this.bash = new Bash({ fs: this.guard(raw), cwd: '/', customCommands: this.commands(),
        commands: getCommandNames().filter(n => !SKIP.has(n)),
        executionLimits: { maxCommandCount: 20000, maxLoopIterations: 20000, maxCallDepth: 60 } });
      this.names = [...new Set([...getCommandNames().filter(n => !SKIP.has(n)), ...this.custom, 'cd', 'exit', 'logout'])].sort();
      this.setUser(user);
    })();
  }

  setUser(user, cwd) {
    const home = USERS[user].home;
    this.user = user; this.cwd = cwd || home; this.functions = []; this.last = 0;
    this.env = { TZ: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', HOME: home, USER: user, LOGNAME: user, HOSTNAME: 'bradster', SHELL: '/bin/bash', TERM: 'xterm-256color', LANG: 'en_CA.UTF-8',
      PATH: '/usr/local/bin:/usr/bin:/bin', PWD: this.cwd, BASH_ALIAS_ll: 'ls -l', BASH_ALIAS_la: 'ls -A' };
  }
  get tilde() { const h = USERS[this.user].home; return this.cwd === h ? '~' : this.cwd.startsWith(h + '/') ? '~' + this.cwd.slice(h.length) : this.cwd; }

  // ---- permissions -------------------------------------------------------
  ownerOf(p) { return this.owner.get(p) || 'root'; }
  async may(p, bit) {
    if (this.user === 'root') return true;
    let st; try { st = await this.raw.stat(p); } catch { return true; }
    return !!((this.ownerOf(p) === this.user ? st.mode >> 6 : st.mode) & bit);
  }
  async reach(p) { for (let d = up(p); ; d = up(d)) { if (!await this.may(d, 1)) return false; if (d === '/') return true; } }
  deny(p, dir) { this.denied.add(p); if (dir) this.deniedDirs.add(p); return new Error(`EACCES: permission denied, '${p}'`); }

  guard(raw) {
    const s = this, wrap = {};
    const walk = async p => { if (!await s.reach(p)) throw s.deny(p); };
    const parentW = async p => {
      await walk(p);
      let d = up(p); while (d !== '/' && !await raw.exists(d)) d = up(d);
      if (!await s.may(d, 2)) throw s.deny(p);
      if (s.user !== 'root' && (await raw.stat(d)).mode & 0o1000 && await raw.exists(p) && s.ownerOf(p) !== s.user) throw s.deny(p);
    };
    const fileW = async p => { await walk(p); p = await real(p); await walk(p); if (await raw.exists(p)) { if (!await s.may(p, 2)) throw s.deny(p); } else await parentW(p); };
    const own = p => { if (!s.owner.has(p)) s.owner.set(p, s.user); };
    const add = (names, pre, post) => { for (const n of names) if (raw[n]) wrap[n] = async (...a) => {
      const paths = a.filter((x, i) => i < 2 && typeof x === 'string').map(norm);
      await pre(paths, a); const r = await raw[n](...a); post?.(paths); return r; }; };
    const real = async p => { try { return norm(await raw.realpath(p)); } catch { return p; } };
    add(['readFile', 'readFileBytes', 'readFileBuffer'], async ([p]) => { await walk(p); p = await real(p); await walk(p); if (!await s.may(p, 4)) throw s.deny(p); });
    add(['stat', 'lstat', 'readlink', 'realpath'], ([p]) => walk(p));
    wrap.exists = async p => { p = norm(p); if (!await s.reach(p)) { s.denied.add(p); return false; } return raw.exists(p); };
    for (const n of ['readdir', 'readdirWithFileTypes']) if (raw[n]) wrap[n] = async p => {
      const q = await real(norm(p)); await walk(q); if (!await s.may(q, 4)) { s.deny(q, true); return []; } return raw[n](p); };
    add(['writeFile', 'appendFile', 'createExclusive'], ([p]) => fileW(p), ([p]) => own(p));
    add(['mkdir'], async ([p]) => { if (!await raw.exists(p)) await parentW(p); }, ([p]) => { for (let d = p; d !== '/' && !s.owner.has(d); d = up(d)) own(d); });
    add(['rm'], ([p]) => parentW(p), ([p]) => { for (const k of s.owner.keys()) if (k === p || k.startsWith(p + '/')) s.owner.delete(k); });
    add(['cp', 'link'], async ([a, b]) => { await walk(a); a = await real(a); await walk(a); if (!await s.may(a, 4)) throw s.deny(a); await fileW(b); }, ([, b]) => own(b));
    add(['mv'], async ([a, b]) => { await parentW(a); await parentW(b); }, ([a, b]) => { s.owner.delete(a); s.owner.set(b, s.user); });
    add(['symlink'], async (_, a) => parentW(norm(a[1])), ([, b]) => own(b));
    add(['chmod', 'utimes'], async ([p]) => { await walk(p); if (s.user !== 'root' && await raw.exists(p) && s.ownerOf(p) !== s.user) throw s.deny(p); });
    return new Proxy(raw, { get: (t, k) => wrap[k] || (typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
  }

  // ---- extra commands ----------------------------------------------------
  commands() {
    const s = this, list = {
      whoami: () => ok(s.user + '\n'),
      logname: () => ok(s.user + '\n'),
      hostname: () => ok('bradster\n'),
      id: ([u = s.user]) => USERS[u] ? ok(`uid=${USERS[u].uid}(${u}) gid=${USERS[u].uid}(${u}) groups=${USERS[u].uid}(${u})\n`) : fail(`id: '${u}': no such user`),
      groups: () => ok(s.user + '\n'),
      ps: a => { const t = new Date().toTimeString().slice(0, 5);
        return ok(a.length ? `USER         PID %CPU %MEM TTY      START COMMAND
root           1  0.0  0.1 ?        08:00 /sbin/init
root         412  0.0  0.2 ?        08:00 /usr/sbin/sshd
root         498  1.3  0.4 tty1     08:00 matrix-rain --brad
${s.user.padEnd(8)}  1296  0.0  0.1 pts/0    ${t} -bash
${s.user.padEnd(8)}  1481  0.0  0.0 pts/0    ${t} ps ${a.join(' ')}
` : `    PID TTY          TIME CMD
   1296 pts/0    00:00:00 bash
   1481 pts/0    00:00:00 ps
`); },
      uptime: () => { const m = Math.floor((Date.now() - s.booted) / 60e3), h = Math.floor(m / 60);
        return ok(` ${new Date().toTimeString().slice(0, 8)} up ${Math.floor(h / 24)} days, ${h % 24}:${String(m % 60).padStart(2, '0')},  1 user,  load average: 0.08, 0.03, 0.01\n`); },
      w: () => ok(`USER     TTY      FROM             LOGIN@   WHAT\n${s.user.padEnd(8)} pts/0    203.0.113.9      ${new Date(s.booted).toTimeString().slice(0, 5)}    -bash\n`),
      uname: a => { const f = a.join(''); return ok(/a/.test(f) ? 'Linux bradster 5.15.0-92-generic #102-Ubuntu SMP x86_64 GNU/Linux\n' : /r/.test(f) ? '5.15.0-92-generic\n' : /m/.test(f) ? 'x86_64\n' : /n/.test(f) ? 'bradster\n' : 'Linux\n'); },
      fortune: () => ok(pick(FORTUNES) + '\n'),
      rot13: async (a, c) => {
        if (!a.length) return s.piped(c) ? ok(rot13(s.piped(c))) : fail('Usage: rot13 <text>, rot13 <file>, or pipe text into it');
        if (a.length === 1) { try { return ok(rot13(await c.fs.readFile(abs(c.cwd, a[0])))); } catch { if (s.denied.has(abs(c.cwd, a[0]))) return fail(`rot13: ${a[0]}: Permission denied`); } }
        return ok(rot13(a.join(' ')) + '\n'); },
      history: () => ok(s.history.map((h, i) => `${String(i + 1).padStart(5)}  ${h}\n`).join('')),
      ls: (a, c) => s.ls(a, c),
      less: (a, c) => s.page('less', a, c), more: (a, c) => s.page('more', a, c),
      man: async ([n], c) => { if (!n) return fail('What manual page do you want?');
        if (MAN[n]) return ok(`${n.toUpperCase()}(1)\n\n  ${n} - ${MAN[n].join('\n\n  ')}\n`);
        if (!s.names.includes(n)) return fail(`No manual entry for ${n}`, 16);
        const r = await c.exec(`${n} --help`, { cwd: c.cwd }); return r.exitCode || !r.stdout ? fail(`No manual entry for ${n}`, 16) : ok(r.stdout); },
      help: () => ok(HELP),
      hint: () => { const h = HINTS[s.user], i = s.hintAt[s.user] || 0; s.hintAt[s.user] = Math.min(i + 1, h.length - 1);
        return ok(`Hint ${i + 1} of ${h.length}: ${h[i]}\n${i < h.length - 1 ? 'Type hint again for more.\n' : ''}`); },
      su: a => { const u = a.filter(x => !x.startsWith('-'))[0] || 'root';
        if (!USERS[u]) return fail(`su: user ${u} does not exist or the user entry does not contain all the required fields`);
        s.action = { type: 'su', user: u }; return ok(); },
      sudo: async (a, c) => { if (s.user !== 'root') return fail(`${s.user} is not in the sudoers file.\nThis incident will be reported.`);
        return a.length ? c.exec(a.map(x => `'${x.replace(/'/g, `'\\''`)}'`).join(' '), { cwd: c.cwd }) : fail('usage: sudo command'); },
      rain: () => { if (s.user !== 'root') return fail('rain: only root can change the weather'); s.action = { type: 'rain' }; return ok(); },
      leaderboard: () => { s.action = { type: 'board' }; return ok(); },
      passwd: () => fail('passwd: Authentication token manipulation error', 10),
      reboot: () => s.user === 'root' ? (s.action = { type: 'reboot' }, ok()) : fail('Failed to reboot system: Interactive authentication required.'),
    };
    for (const e of ['vi', 'vim', 'nano', 'emacs']) list[e] = () => fail(`${e}: not installed. To write a file, try: echo "text" > file.txt`, 127);
    for (const e of ['ssh', 'ping', 'curl', 'wget']) list[e] = () => fail(`${e}: Network is unreachable`, 2);
    this.custom = Object.keys(list);
    return this.custom.map(n => defineCommand(n, async (a, c) => list[n](a, c)));
  }
  piped(c) { return typeof c.stdin === 'string' ? c.stdin : new TextDecoder().decode(c.stdin || new Uint8Array()); }
  async page(name, a, c) {
    const f = a.filter(x => !x.startsWith('-'));
    if (!f.length) return s_in(this.piped(c)) ? ok(this.piped(c)) : fail(`${name}: missing file name`);
    let out = '';
    for (const x of f) { const p = abs(c.cwd, x); try { out += await c.fs.readFile(p); } catch { return { stdout: out, stderr: `${name}: ${x}: ${this.why(p)}\n`, exitCode: 1 }; } }
    return ok(out);
  }
  why(p) { return this.denied.has(p) ? 'Permission denied' : 'No such file or directory'; }

  async ls(args, c) {
    const o = {}, paths = []; let end = false;
    for (const a of args) {
      if (end || a === '-' || !a.startsWith('-')) paths.push(a);
      else if (a === '--') end = true;
      else if (a === '--all') o.a = 1; else if (/^--color/.test(a)) o.color = !/never/.test(a);
      else if (a.startsWith('--')) return fail(`ls: unrecognized option '${a}'`, 2);
      else for (const f of a.slice(1)) { if (!'aAlhR1drtSF'.includes(f)) return fail(`ls: invalid option -- '${f}'`, 2); o[f] = 1; }
    }
    if (!paths.length) paths.push('.');
    const color = this.tty || o.color, err = [], out = [], files = [], dirs = [];
    const row = async (name, p) => { const st = await c.fs.lstat(p); return { name, p, st, link: st.isSymbolicLink ? await c.fs.readlink(p) : '' }; };
    const order = r => { r.sort((x, y) => o.t ? y.st.mtime - x.st.mtime : o.S ? y.st.size - x.st.size : x.name.replace(/^\./, '').localeCompare(y.name.replace(/^\./, ''))); if (o.r) r.reverse(); return r; };
    const isBin = p => /^(\/usr)?\/bin\//.test(p);
    const paint = r => { const x = !r.st.isDirectory && !r.link && (r.st.mode & 0o111 || isBin(r.p));
      const n = color ? (r.st.isDirectory ? `\x1b[1;34m${r.name}\x1b[0m` : r.link ? `\x1b[1;36m${r.name}\x1b[0m` : x ? `\x1b[1;32m${r.name}\x1b[0m` : r.name) : r.name;
      return n + (o.F ? r.st.isDirectory ? '/' : x ? '*' : '' : ''); };
    const show = rows => {
      if (o.l) { const size = r => { const n = r.st.isDirectory ? 4096 : r.st.size; return o.h && n >= 1024 ? (n / 1024).toFixed(1) + 'K' : String(n); };
        const w = Math.max(1, ...rows.map(r => size(r).length)), ow = Math.max(1, ...rows.map(r => this.ownerOf(r.p).length));
        for (const r of rows) { let m = r.st.mode; if (isBin(r.p)) m = 0o755; const u = this.ownerOf(r.p).padEnd(ow);
          const bits = [...'rwxrwxrwx'].map((ch, i) => m >> (8 - i) & 1 ? ch : '-').join('');
          out.push(`${r.st.isDirectory ? 'd' : r.link ? 'l' : '-'}${m & 0o1000 ? bits.slice(0, 8) + 't' : bits} ${r.st.isDirectory ? 2 : 1} ${u} ${u} ${size(r).padStart(w)} ${stamp(new Date(r.st.mtime)).slice(0, -3)} ${paint(r)}${r.link ? ' -> ' + r.link : ''}`); }
      } else if (o[1] || !this.tty) rows.forEach(r => out.push(paint(r)));
      else if (rows.length) { const n = rows.length; let cols = n, ws;
        for (; cols > 1; cols--) { const h = Math.ceil(n / cols); ws = [];
          for (let i = 0; i < n; i++) { const k = Math.floor(i / h); ws[k] = Math.max(ws[k] || 0, rows[i].name.length + 2); }
          if (ws.reduce((a, b) => a + b, 0) - 2 <= this.cols) break; }
        const h = Math.ceil(n / cols);
        for (let y = 0; y < h; y++) { let l = ''; for (let i = y; i < n; i += h) l += paint(rows[i]) + (i + h < n ? ' '.repeat(ws[Math.floor(i / h)] - rows[i].name.length) : ''); out.push(l); } }
    };
    for (const p of paths) { const q = abs(c.cwd, p); try { const r = await row(p, q); (r.st.isDirectory && !o.d ? dirs : files).push(r); } catch { err.push(`ls: cannot access '${p}': ${this.why(q)}`); } }
    show(order(files));
    const queue = order(dirs), many = paths.length > 1 || o.R;
    while (queue.length) { const d = queue.shift();
      if (!await this.may(d.p, 4)) { err.push(`ls: cannot open directory '${d.name}': Permission denied`); continue; }
      let names = await c.fs.readdir(d.p); if (!o.a && !o.A) names = names.filter(n => !n.startsWith('.'));
      const rows = []; for (const n of names) rows.push(await row(n, d.p === '/' ? '/' + n : d.p + '/' + n));
      order(rows); if (o.a) rows.unshift(await row('.', d.p), await row('..', up(d.p)));
      if (many) { if (out.length) out.push(''); out.push(d.name + ':'); }
      if (o.l) out.push(`total ${rows.length * 4}`);
      show(rows);
      if (o.R) queue.unshift(...rows.filter(r => r.st.isDirectory && r.name !== '.' && r.name !== '..').map(r => ({ ...r, name: d.name.replace(/\/$/, '') + '/' + r.name })));
    }
    return { stdout: out.length ? out.join('\n') + '\n' : '', stderr: err.length ? err.join('\n') + '\n' : '', exitCode: err.length ? 2 : 0 };
  }

  // ---- running a line ----------------------------------------------------
  // Returns {out, err, more, action}. more means the command is not finished yet.
  async run(text, signal) {
    await this.ready;
    this.denied.clear(); this.deniedDirs.clear(); this.action = null;
    const line = text.trim();
    if (/^(exit|logout)(\s+\d+)?$/.test(line)) return { out: '', err: '', action: { type: 'exit' } };
    const doc = text.match(/<<-?\s*['"]?(\w+)/);
    if (/\\$/.test(text) || doc && !text.split('\n').slice(1).some(l => l.trim() === doc[1])) return { more: true };
    const bare = text.replace(/'[^']*'|"[^"]*"/g, '');
    this.tty = !/[|>`]|\$\(/.test(bare);
    let cmd = text.replace(/^(\s*)([\w.-]+)/, (m, sp, w) => this.env['BASH_ALIAS_' + w] ? sp + this.env['BASH_ALIAS_' + w] : m);
    if (/\$\?/.test(text)) cmd = `(exit ${this.last})\n${cmd}`;
    if (this.functions.length) cmd = this.functions.join('\n') + '\n' + cmd;
    let r;
    try { r = await this.bash.exec(cmd, { env: this.env, replaceEnv: true, cwd: this.cwd, signal }); }
    catch (e) { return { out: '', err: signal?.aborted ? '' : `bash: ${e.message}\n` }; }
    let err = signal?.aborted ? '' : r.stderr;
    if (r.exitCode === 2 && /syntax error|unexpected EOF/.test(err)) {
      const near = err.match(/unexpected token `(fi|done|esac|})'/);
      if (/unexpected EOF|got EOF/.test(err) || near && !new RegExp(near[1] === '}' ? '}' : `\\b${near[1]}\\b`).test(bare)) return { more: true };
      err = err.replace(/Parse error at [\d:]+ (syntax error )?/, '');
    }
    if (/^\s*(function\s+[\w-]+|[\w-]+\s*\(\s*\))/.test(text) && !r.exitCode) this.functions.push(text);
    err = err.replace(/^(.*?: )(?:cannot \w+ )?(['"‘]?)([^'"‘’:]+)['"’]?: No such file or directory$/gm, (m, a, q, p) => this.denied.has(abs(this.cwd, p)) ? m.replace('No such file or directory', 'Permission denied') : m)
      .replace(/EACCES: permission denied, '(.*?)'/g, '$1: Permission denied');
    if (this.denied.size) err = err.replace(/^(\S+: )<path>: No such file or directory$/gm, (m, a) => `${a}${[...this.denied][0]}: Permission denied`);
    err = err.replace(/^(.*'(.*?)': )(?:<path>|\2): /gm, '$1').replace(/^.*too many (commands|iterations).*$/gm, 'bash: stopped: that was never going to finish')
      .replace(/^.*(maxLoopIterations|maxCallDepth).*$/gm, 'bash: stopped: that was never going to finish');
    const word = text.trim().split(/\s+/)[0];
    if (!/2>/.test(bare) && word !== 'ls') for (const d of this.deniedDirs) if (!err.includes(`${d}': Perm`)) err += `${word}: '${d}': Permission denied\n`;
    const pwd = r.env?.PWD;
    if (pwd && pwd !== this.cwd && !await this.may(pwd, 1)) { err += `bash: cd: ${pwd}: Permission denied\n`; r.exitCode = 1; r.env.PWD = this.cwd; }
    if (r.env) { this.env = { ...r.env }; this.cwd = r.env.PWD || this.cwd; }
    this.last = r.exitCode;
    return { out: r.stdout, err, action: this.action };
  }

  async complete(line) {
    const word = line.match(/[^\s|;&<>"']*$/)[0], before = line.slice(0, line.length - word.length);
    let hits;
    if (/(^|[|;&]\s*)$/.test(before) && !word.includes('/')) hits = this.names.filter(n => n.startsWith(word)).map(n => n + ' ');
    else if (/(^|\s)(su|man)\s+$/.test(before)) hits = (/su\s+$/.test(before) ? Object.keys(USERS) : this.names).filter(n => n.startsWith(word)).map(n => n + ' ');
    else {
      const i = word.lastIndexOf('/') + 1, dir = word.slice(0, i), base = word.slice(i);
      const d = abs(this.cwd, dir.replace(/^~(?=\/)/, USERS[this.user].home) || '.');
      hits = [];
      if (await this.reach(d) && await this.may(d, 5)) try {
        for (const n of await this.raw.readdir(d)) if (n.startsWith(base) && (base || !n.startsWith('.')))
          hits.push(dir + n + ((await this.raw.stat(d + '/' + n)).isDirectory ? '/' : ' '));
      } catch { /* not a folder */ }
    }
    if (!hits.length) return { line, list: [] };
    let pre = hits[0]; for (const h of hits) while (!h.startsWith(pre)) pre = pre.slice(0, -1);
    return { line: before + pre, list: hits.length > 1 ? hits.map(h => h.trim().replace(/^.*\/(?=.)/, '')) : [] };
  }
}
const s_in = x => x && x.length;

const HELP = `Look around   ls  cd  pwd  tree  find  file
Read files    cat  head  tail  less  wc
Search, sort  grep  awk  sed  sort  uniq  cut  tr
This machine  whoami  id  su  ps  uptime  uname  date
For fun       fortune  leaderboard

Pipes, redirects, variables, loops and functions work.
man NAME explains a command. Tab completes. Stuck? Type hint.
`;
const MAN = {
  ls: ['list files', 'ls [-l details] [-a include hidden] [-R go into folders] [path]'],
  cat: ['print files', 'cat FILE...'],
  cd: ['change folder', 'cd DIR    cd ..    cd -    cd alone goes home'],
  grep: ['print lines that match', 'grep [-i ignore case] [-v lines that do not match] [-c count] [-r folders] PATTERN FILE'],
  find: ['look for files', 'find DIR -name "PATTERN" [-type f|d]'],
  sort: ['sort lines', 'sort [-n by number] [-r reversed] [-u drop repeats]'],
  uniq: ['squash repeated neighbouring lines', 'uniq [-c count them] [-u only lines seen once]', 'Sort first, or repeats are not neighbours.'],
  awk: ['work on columns', "awk '{print $2}' FILE prints the second column"],
  tr: ['swap characters', 'tr a-z A-Z < FILE'],
  su: ['become another user', 'su USER    asks for the password. exit goes back.'],
  rot13: ['shift letters 13 places', 'rot13 FILE, rot13 TEXT, or pipe text into it. Doing it twice undoes it.'],
  leaderboard: ['fastest players to reach root', 'The clock starts when you first log in as guest.'],
  man: ['show the manual', 'You found it.'],
  hint: ['a nudge for the current account', 'Type it again for a bigger nudge.'],
};
