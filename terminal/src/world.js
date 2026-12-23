// The pretend machine: accounts, files and puzzle text. SPOILERS below.
export const rot13 = s => s.replace(/[a-z]/gi, c => String.fromCharCode(c.charCodeAt(0) + (c.toLowerCase() < 'n' ? 13 : -13)));
const un = s => atob(s);

// Passwords are checked by SHA-256. guest has none.
export const USERS = {
  guest: { uid: 1001, home: '/home/guest', hash: null },
  elf: { uid: 1002, home: '/home/elf', hash: '57c63d5a157ce1cd98e657cf3363fed8d188fab934e1917a2559b736b6b7db67' },
  sysop: { uid: 1000, home: '/home/sysop', hash: 'f789f2cb2ad0d719000ac333312b562201659ac0f3bb3a01160ca59fe1e57c85' },
  root: { uid: 0, home: '/root', hash: 'b9049bd8a5ba1f92840bc381b08d15ec7d9b4350aae5329d46636951adbc0f84' },
};

export const HINTS = {
  guest: ['Look in every folder. Are you sure you have seen every file?',
    'ls keeps some things to itself. man ls lists its options.',
    'Names that start with a dot are hidden. Try: find . -name ".*"    Then cat what turns up, and switch user with: su elf'],
  elf: ['secret.txt is not random. The spaces and punctuation look about right, only the letters are wrong.',
    'Every letter has moved the same distance along the alphabet. Julius Caesar did this too.',
    'Halfway round the alphabet is 13 letters. Try: rot13 secret.txt'],
  sysop: ['Read notes.txt. What would the log show if you typed a password in the wrong box?',
    'Most of the log is bots. Work out what they have in common, then look for what does not fit.',
    `Count the names that were tried. Try: grep "invalid user" /var/log/auth.log | awk '{print $11}' | sort | uniq -c`],
  root: ['You are root. There is nobody left to become. Try: cat congrats.txt'],
};

const QUOTES = [
  '"The only way to do great work is to love what you do." - Steve Jobs',
  '"Innovation distinguishes between a leader and a follower." - Steve Jobs',
  '"Be yourself; everyone else is already taken." - Oscar Wilde',
  '"Two things are infinite: the universe and human stupidity." - Albert Einstein',
  '"In the middle of difficulty lies opportunity." - Albert Einstein',
  '"The future belongs to those who believe in the beauty of their dreams." - Eleanor Roosevelt',
  '"It is during our darkest moments that we must focus to see the light." - Aristotle',
  '"Life is what happens when you are busy making other plans." - John Lennon',
  '"The way to get started is to quit talking and begin doing." - Walt Disney',
  '"Do not go where the path may lead, go instead where there is no path." - Ralph Waldo Emerson'];
export const FORTUNES = [
  'A computer program does what you tell it to do, not what you want it to do.',
  'The best way to predict the future is to implement it.',
  "There are only 10 types of people: those who understand binary and those who don't.",
  'To err is human, to really foul up requires the root password.',
  "Unix is user-friendly. It's just very selective about who its friends are.",
  "I'd explain it to you, but your kernel wouldn't understand.",
  'Real programmers count from 0.'];
export const pick = a => a[Math.floor(Math.random() * a.length)];

// Root's message of the day. The second picture says which colour each character gets.
const ART = String.raw`
          *                   _____
         /^\                 |     |
        /o^^\                |=====|
       /^^*^^\             __|_____|__
        /^^o\               (  o o  )
       /*^^^^\              (   >   )
      /^^^o^^*\              ( '-' )
        /^^^\             \_(~~~~~~~)_/
       /^o^^*\             (    o    )
      /^^^^^^^\           (     o     )
     /*^^o^^*^o\          (     o     )
        |___|              '._______.'`;
const HUE = { tree: { '*': 33, o: 31, '^': 32, '/': 32, '\\': 32, '|': 33, _: 33 }, man: { '|': 36, '=': 31, _: 36, '>': 33, o: 34, '~': 31, '\\': 33, '/': 33 } };
const ink = (n, c) => `\x1b[1;${n}m${c}\x1b[0m`;
export const ROOT_MOTD = ART.split('\n').map((row, y) => [...row].map((c, x) => {
  if (c === ' ') return c;
  if (x < 18) return ink(HUE.tree[c] || 37, c);
  return ink(y > 5 && c === '_' ? 37 : HUE.man[c] || 37, c);
}).join('')).join('\n')
  + '\n' + [...'~*'.repeat(20)].map((c, i) => c === '*' ? ink([31, 32, 33, 36][(i >> 1) % 4], c) : ink(37, c)).join('')
  + '\n\n' + ' '.repeat(9) + [..."SEASON'S GREETINGS!!!"].map((c, i) => ink([31, 32, 33, 36, 35][i % 5], c)).join('') + '\n\n';

export const CONGRATS = `
  *  .  *   YOU ARE ROOT   *  .  *

You found a hidden file, undid a cipher and
picked one line out of a noisy log.

Merry Christmas and Happy New Year!!
`;

const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const p2 = n => String(n).padStart(2, '0');
export const stamp = d => `${MON[d.getMonth()]} ${String(d.getDate()).padStart(2)} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;

function authLog(now) {
  let seed = 1977;
  const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  const bots = ['admin', 'test', 'oracle', 'ubuntu', 'postgres', 'pi', 'ftpuser', 'minecraft', 'support', 'jenkins'];
  const out = [], N = 420, slip = 287;
  let t = now.getTime() - 17 * 3600e3;
  for (let i = 0; i < N; i++) {
    t += 60e3 + rnd(300) * 1000 / 2;
    const pre = `${stamp(new Date(t))} bradster `, pid = 1200 + i * 3 + rnd(3), port = 30000 + rnd(30000);
    const ip = rnd(2) ? `203.0.113.${1 + rnd(250)}` : `198.51.100.${1 + rnd(250)}`;
    const k = rnd(10);
    if (i === slip) out.push(`${pre}sshd[${pid}]: Failed password for invalid user ${un('dGluc2VsLTQ0NzE=')} from 192.168.1.20 port ${port} ssh2`);
    else if (i === slip + 1) out.push(`${pre}sshd[${pid}]: Accepted password for sysop from 192.168.1.20 port ${port} ssh2`);
    else if (k < 7) out.push(`${pre}sshd[${pid}]: Failed password for invalid user ${bots[rnd(bots.length)]} from ${ip} port ${port} ssh2`);
    else if (k < 9) out.push(`${pre}CRON[${pid}]: pam_unix(cron:session): session opened for user root by (uid=0)`);
    else out.push(`${pre}sshd[${pid}]: Connection closed by ${ip} port ${port} [preauth]`);
  }
  return out.join('\n') + '\n';
}

// path -> [owner, mode, content]; content undefined means a directory
export function buildWorld(now = new Date()) {
  const rc = u => ({
    [`/home/${u}/.bashrc`]: [u, 0o644, "# ~/.bashrc\nalias ll='ls -l'\nalias la='ls -A'\n"],
    [`/home/${u}/.profile`]: [u, 0o644, '# ~/.profile\n[ -f ~/.bashrc ] && . ~/.bashrc\n'],
  });
  const d = (o = 'root', m = 0o755) => [o, m];
  return {
    '/bin': d(), '/dev': d(), '/etc': d(), '/home': d(), '/proc': d(), '/usr': d(), '/usr/bin': d(), '/usr/lib': d(),
    '/usr/local': d(), '/usr/share': d(), '/var': d(), '/var/cache': d(), '/var/log': d(), '/var/mail': d(),
    '/tmp': d('root', 0o1777), '/root': d('root', 0o700),
    '/home/guest': d('guest', 0o755), '/home/elf': d('elf', 0o700), '/home/sysop': d('sysop', 0o700),
    ...rc('guest'), ...rc('elf'), ...rc('sysop'),

    '/etc/passwd': ['root', 0o644, `root:x:0:0:root:/root:/bin/bash
daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin
bin:x:2:2:bin:/bin:/usr/sbin/nologin
sys:x:3:3:sys:/dev:/usr/sbin/nologin
games:x:5:60:games:/usr/games:/usr/sbin/nologin
www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin
sysop:x:1000:1000:System Operator:/home/sysop:/bin/bash
guest:x:1001:1001:Guest:/home/guest:/bin/bash
elf:x:1002:1002:Workshop Elf:/home/elf:/bin/bash
nobody:x:65534:65534:nobody:/nonexistent:/usr/sbin/nologin
`],
    '/etc/shadow': ['root', 0o600, 'root:nice-try:20000:0:99999:7:::\n'],
    '/etc/hosts': ['root', 0o644, `127.0.0.1       localhost
127.0.1.1       bradster
::1             localhost ip6-localhost ip6-loopback
ff02::1         ip6-allnodes
ff02::2         ip6-allrouters
`],
    '/etc/hostname': ['root', 0o644, 'bradster\n'],
    '/etc/motd': ['root', 0o644, 'Welcome to UNIX System v2.1\n'],
    '/etc/fstab': ['root', 0o644, '# <file system> <mount point> <type> <options> <dump> <pass>\n/dev/sda1       /               ext4    defaults  0       1\ntmpfs           /tmp            tmpfs   defaults  0       0\n'],
    '/etc/resolv.conf': ['root', 0o644, 'nameserver 127.0.0.53\n'],
    '/var/log/auth.log': ['sysop', 0o640, authLog(now)],
    '/var/log/boot.log': ['root', 0o644, '[  OK  ] Started Matrix rain.\n[  OK  ] Reached target Terminal.\n[ WARN ] sleigh.service: no reindeer found, continuing anyway.\n'],

    '/home/guest/README.txt': ['guest', 0o644, `Four accounts live on this machine: guest, elf, sysop and root.
Each one is hiding the password for the next.
There is a holiday surprise waiting for whoever makes it to root.

The password for elf is somewhere in this directory tree.

Stuck? Type hint.
`],
    '/home/guest/TODO.txt': ['guest', 0o644, 'My To Do List...\n\n1) finish the site\n2) push to github\n3) sleep\n'],

    '/home/guest/workshop': d('guest'), '/home/guest/workshop/toys': d('guest'), '/home/guest/workshop/ribbon': d('guest'), '/home/guest/workshop/coal': d('guest'),
    '/home/guest/workshop/toys/trains.txt': ['guest', 0o644, '12 wooden trains, 11 whistles. Find the missing whistle.\n'],
    '/home/guest/workshop/toys/robots.txt': ['guest', 0o644, 'User-agent: *\nDisallow: /coal\n'],
    '/home/guest/workshop/ribbon/colours.txt': ['guest', 0o644, 'red\ngreen\ngold\nsilver\n'],
    '/home/guest/workshop/coal/list.txt': ['guest', 0o644, 'People who use cat on one file and pipe it to grep.\n'],
    '/home/guest/workshop/coal/.nothing-to-see-here': ['guest', 0o600, un('ZWxmIHBhc3N3b3JkOiBnaW5nZXJicmVhZA==') + '\n'],

    '/home/elf/README.txt': ['elf', 0o644, `Hi elf,

The sysop password is in secret.txt.
I took precautions, in case someone else gets in here.

 - sysop
`],
    '/home/elf/secret.txt': ['elf', 0o600, `${rot13(pick(QUOTES))}\n\nGur cnffjbeq sbe flfbc vf: fabjtybor-88\n`],

    '/home/sysop/notes.txt': ['sysop', 0o600, `Note to self:

Did it again. Typed root's password where the user name goes.
Every login attempt ends up in /var/log/auth.log, so I need to
clean that up before anyone notices.
`],
    '/root/motd': ['root', 0o644, ROOT_MOTD],
    '/root/congrats.txt': ['root', 0o600, CONGRATS],
  };
}
