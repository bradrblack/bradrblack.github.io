// The terminal on the page: login box, scrollback, input line and phone key bar.
import { Session, checkPassword } from './shell.js';
import * as board from './board.js';
import { USERS, ROOT_MOTD, CONGRATS } from './world.js';

const $ = id => document.getElementById(id);
const term = $('terminal'), out = $('output'), line = $('line'), promptEl = $('prompt'), input = $('command-input'), scroll = $('terminal-content');
const KEY = 'bradster-terminal';
let solved = new Set(['guest']);
try { for (const u of JSON.parse(localStorage.getItem(KEY) || '[]')) if (USERS[u]) solved.add(u); } catch { /* no storage */ }
const save = u => { solved.add(u); try { localStorage.setItem(KEY, JSON.stringify([...solved])); } catch { /* no storage */ } };

let session = null, mode = 'user', loginName = '', pending = '', busy = null, hist = [], histAt = 0, draft = '', proof = '';

// Everything is added as text, never as HTML. Colour codes become spans.
function print(text, cls) {
  const clear = text.lastIndexOf('\x1b[2J');
  if (clear >= 0) { out.textContent = ''; text = text.slice(clear + 4).replace(/^\x1b\[(H|3J)/g, ''); }
  let color = cls || '';
  for (const part of text.split(/(\x1b\[[\d;]*[A-Za-z])/)) {
    const m = part.match(/^\x1b\[([\d;]*)([A-Za-z])$/);
    if (m) { if (m[2] === 'm') { const c = m[1].match(/3[1-7]/); color = c ? 'c' + c[0] : cls || ''; } continue; }
    if (!part) continue;
    if (!color) { out.append(part); continue; }
    const s = document.createElement('span'); s.className = color; s.textContent = part; out.append(s);
  }
  while (out.childNodes.length > 4000) out.firstChild.remove();
}
const bottom = () => { scroll.scrollTop = scroll.scrollHeight; };

function setPrompt() {
  promptEl.textContent = '';
  const add = (t, c) => { const s = document.createElement('span'); s.textContent = t; s.className = c; promptEl.append(s); };
  if (mode === 'user') add('username: ', '');
  else if (mode === 'pass' || mode === 'su') add('password: ', '');
  else if (mode === 'initials') add('initials: ', 'c33');
  else if (pending) add('> ', '');
  else { add(session.user, 'prompt-user'); add('@', 'prompt-at'); add('bradster', 'prompt-host'); add(':', ''); add(session.tilde, 'prompt-dir'); add(session.user === 'root' ? '# ' : '$ ', 'prompt-symbol'); }
  input.classList.toggle('masked', mode === 'pass' || mode === 'su');
}
function echo(text) { for (const n of promptEl.childNodes) print(n.textContent, n.className); print(text + '\n'); }

function loginScreen() {
  session = null; mode = 'user'; pending = ''; hist = []; histAt = 0; out.textContent = '';
  print('UNIX System v2.1 (bradster)\n\n');
  const known = [...solved].filter(u => u !== 'guest');
  print(known.length ? `Accounts you have unlocked: guest, ${known.join(', ')}\n\n` : 'The guest account needs no password.\n\n', 'dim');
  document.body.classList.remove('festive'); setPrompt();
}
async function logIn(user) {
  const first = !solved.has(user); save(user);
  session = new Session(user); measure(); await session.ready; mode = 'shell';
  out.textContent = '';
  print(`Last login: ${new Date().toString()}\nWelcome to UNIX System v2.1\n`);
  if (user === 'root') greet(); else print('Type help for commands, hint if you are stuck.\n\n', 'dim');
  if (user === 'root') festive(true);
}
const festive = on => document.body.classList.toggle('festive', on);

async function submit() {
  if (busy) return;
  // Phone keyboards swap in curly quotes and long dashes, which a shell cannot read.
  const text = input.value.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/—/g, '--').replace(/–/g, '-').replace(/…/g, '...').replace(/\u00a0/g, ' ');
  input.value = '';
  busy = new AbortController();
  try {
    if (mode === 'user') {
      echo(text); loginName = text.trim().toLowerCase();
      if (loginName === 'guest') { await board.begin(); await logIn('guest'); } else if (loginName) mode = 'pass';
    } else if (mode === 'pass' || mode === 'su') {
      echo('');
      const good = await checkPassword(loginName, text);
      if (good) { board.unlocked(loginName); if (loginName === 'root') proof = text.trim(); }
      if (mode === 'pass') { if (good) await logIn(loginName); else { print('Login incorrect\n\n'); mode = 'user'; } }
      else { mode = 'shell'; if (good) become(loginName); else print('su: Authentication failure\n'); }
      if (good && loginName === 'root' && board.finished()) { print('Add yourself to the leaderboard: one to three letters.\nLeave it blank to skip.\n\n', 'c33'); mode = 'initials'; }
    } else if (mode === 'initials') {
      echo(text); const who = text.trim().toUpperCase();
      if (!who) { mode = 'shell'; board.drop(); print('Skipped. Type leaderboard to see the others.\n'); }
      else if (!/^[A-Z]{1,3}$/.test(who)) print('Letters only, up to three.\n');
      else { line.hidden = true;
        try { const mine = await board.submit(who, proof); mode = 'shell'; print(await board.table(mine)); }
        catch (e) { print(e.message + '\n'); if (e.final) mode = 'shell'; else if (mode === 'initials') print('Try again, or leave it blank to skip.\n'); } }
    } else {
      echo(text);
      const full = pending ? pending + '\n' + text : text;
      if (full.trim()) {
        if (text.trim() && hist[hist.length - 1] !== text) hist.push(text);
        if (!pending) session.history.push(text); else session.history[session.history.length - 1] = full.replace(/\n/g, '; ');
        histAt = hist.length; line.hidden = true;
        const r = await session.run(full, busy.signal);
        if (r.more) pending = full;
        else { pending = ''; print(r.out); if (r.out && !r.out.endsWith('\n')) print('\n'); print(r.err); await act(r.action); }
      }
    }
  } catch (e) { print(`bash: ${e.message}\n`); pending = ''; }
  busy = null; line.hidden = false; setPrompt(); if (greeted) { greeted = false; input.blur(); } else input.focus({ preventScroll: true }); bottom();
}
// Root's greeting. On a phone the keyboard drops so the whole picture shows; a tap brings it back.
let greeted = false;
function greet() { print(ROOT_MOTD); print(CONGRATS.trimStart().replace(/^/, '  ') + '\n'); greeted = matchMedia('(pointer: coarse)').matches; }

function become(user) {
  const first = !solved.has(user); save(user);
  session.stack.push({ user: session.user, cwd: session.cwd }); session.setUser(user);
  if (user === 'root') greet();
  else if (first) print(`\nYou are now ${user}.\n`, 'c32');
  if (user === 'root') festive(true);
}
async function act(a) {
  if (!a) return;
  if (a.type === 'su') { if (session.user === 'root' || a.user === 'guest') become(a.user); else { loginName = a.user; mode = 'su'; } }
  if (a.type === 'exit') { print('logout\n'); const back = session.stack.pop(); if (back) session.setUser(back.user, back.cwd); else setTimeout(loginScreen, 400); }
  if (a.type === 'rain') print(document.body.classList.toggle('festive') ? 'Festive rain is on. Close the terminal with the x to see it.\n' : 'Back to green rain. Type rain again for festive.\n');
  if (a.type === 'board') {
    if (!board.on) print('leaderboard: not open yet\n');
    else try { print(await board.table()); } catch (e) { print(`leaderboard: ${e.message}\n`); }
  }
  if (a.type === 'reboot') { print('The system will reboot now!\n'); setTimeout(loginScreen, 900); }
}

async function key(k) {
  if (k === 'Tab') {
    if (mode !== 'shell' || busy) return;
    const at = input.selectionStart, rest = input.value.slice(at), r = await session.complete(input.value.slice(0, at));
    if (r.list.length && r.line === input.value.slice(0, at)) { echo(input.value); print(r.list.join('  ') + '\n'); bottom(); }
    input.value = r.line + rest; input.setSelectionRange(r.line.length, r.line.length);
  } else if (k === 'Up' || k === 'Down') {
    if (mode !== 'shell') return;
    if (histAt === hist.length) draft = input.value;
    histAt = Math.max(0, Math.min(hist.length, histAt + (k === 'Up' ? -1 : 1)));
    input.value = histAt === hist.length ? draft : hist[histAt];
    input.setSelectionRange(input.value.length, input.value.length);
  } else if (k === 'Ctrl-C') {
    if (busy) { busy.abort(); print('^C\n'); return; }
    echo((mode === 'shell' ? input.value : '') + '^C'); input.value = ''; pending = ''; histAt = hist.length;
    if (mode === 'pass') mode = 'user'; if (mode === 'su') mode = 'shell'; if (mode === 'initials') { mode = 'shell'; board.drop(); } setPrompt(); bottom();
  } else if (k === 'Clear') { out.textContent = ''; }
  else { const a = input.selectionStart, b = input.selectionEnd; input.setRangeText(k, a, b, 'end'); }
}

input.addEventListener('keydown', e => {
  if (e.isComposing && e.key !== 'Enter') return;
  const c = e.ctrlKey && !e.metaKey && e.key.toLowerCase();
  const k = { Tab: 'Tab', ArrowUp: 'Up', ArrowDown: 'Down' }[e.key] || (c === 'c' && input.selectionStart === input.selectionEnd ? 'Ctrl-C' : c === 'l' ? 'Clear' : '');
  if (k === 'Tab' && e.shiftKey) return;
  if (k) { e.preventDefault(); key(k); }
});
$('line').addEventListener('submit', e => { e.preventDefault(); submit(); });
document.addEventListener('keydown', e => { if (busy && e.ctrlKey && e.key === 'c') key('Ctrl-C'); });
for (const b of document.querySelectorAll('#keys button')) {
  b.addEventListener('pointerdown', e => e.preventDefault()); // keep the phone keyboard open
  b.addEventListener('click', () => { key(b.dataset.k || b.textContent); input.focus({ preventScroll: true }); });
}
term.addEventListener('click', e => { if (!e.target.closest('button') && !String(getSelection())) input.focus({ preventScroll: true }); });

function measure() {
  const s = document.createElement('span'); s.textContent = 'M'.repeat(20); s.style.position = 'absolute'; out.append(s);
  const w = s.getBoundingClientRect().width / 20; s.remove();
  if (session && w) session.cols = Math.max(20, Math.floor(out.clientWidth / w));
}
// Keep the prompt above the phone keyboard.
const vv = window.visualViewport;
function fit() {
  const s = document.documentElement.style;
  s.setProperty('--vh', (vv ? vv.height : innerHeight) + 'px'); s.setProperty('--top', (vv ? vv.offsetTop : 0) + 'px');
  measure(); bottom();
}
addEventListener('resize', fit); vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit); fit();

$('start-button').addEventListener('click', () => { $('start-button').style.display = 'none'; term.style.display = 'flex'; if (!session) loginScreen(); fit(); input.focus({ preventScroll: true }); });
$('close').addEventListener('click', () => { input.blur(); term.style.display = 'none'; $('start-button').style.display = 'block'; });
setTimeout(() => { $('start-button').style.display = 'block'; }, 5000);
