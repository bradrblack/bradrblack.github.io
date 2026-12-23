# bradster.ca

A pretend Unix machine that runs in your browser. Log in as `guest`, use a real
shell language, and solve three small puzzles to work your way up to `root`.

Play it at **[bradster.ca](https://bradster.ca)**. The previous version is still
at [bradster.ca/2025](https://bradster.ca/2025).

> This README has no puzzle answers. `terminal/src/world.js` and
> `terminal/test.mjs` do.

## How it works

The site is static files on GitHub Pages. There is no real Linux machine behind
the prompt: commands are interpreted by JavaScript in the visitor's own tab, on
files that exist only in memory.

```mermaid
flowchart LR
  you([You type a line]) --> ui[ui.js<br>screen and keyboard]
  ui --> shell[shell.js<br>user, permissions, session]
  shell --> bash[just-bash<br>runs the command]
  bash --> fs[(files in memory)]
  world[world.js<br>files and puzzles] --> fs
  ui -. scores only .-> board[(Cloudflare Worker<br>leaderboard)]
```

### The shell

[just-bash](https://github.com/vercel-labs/just-bash) is a bash interpreter
written in TypeScript. It understands pipes, redirects, variables, loops and
functions, and it comes with its own versions of `grep`, `awk`, `sed`, `sort`,
`find` and many others.

It runs one script at a time and has no idea of a login session, so
`terminal/src/shell.js` adds the rest:

- **State between commands.** The current folder, variables, aliases and
  functions are saved after each line and handed back for the next one.
- **Users and permissions.** Every file has an owner and a mode. A wrapper
  around the file system checks them on each read and write, which is why
  `guest` gets "Permission denied" in `/root`.
- **Unfinished lines.** An open quote, loop or heredoc gives a `>` prompt.
- **Extra commands.** `su`, `ls` with colours, `man`, `ps`, `hint`,
  `leaderboard` and more.
- **Tab completion** for commands and paths.

### The screen

`terminal/src/ui.js` is a scrolling block of text with a normal text box at the
end, not a terminal emulator. That keeps typing, scrolling and copying natural
on a phone. The cost is that full-screen programs such as `vim` cannot run.

It also turns colour codes into styled text, adds a row of hard-to-type keys on
phones, straightens the curly quotes phone keyboards insert, and keeps the
prompt above the on-screen keyboard. The falling characters are a canvas drawn
by a short script in `index.html`.

### The puzzles

`terminal/src/world.js` describes the machine: folders, files, owners, hints and
the generated login log. Each account hides the password for the next:

`guest` → `elf` → `sysop` → `root`

Passwords are compared as SHA-256 hashes. That only stops a casual look: the
whole game is sent to the browser, so anyone who reads the source can find the
answers.

### The leaderboard

A static site cannot store scores, so `leaderboard/` holds a small Cloudflare
Worker with a D1 database. It hands out a signed start time at the first guest
login and works out the finishing time itself. It stores initials, seconds and
the date. Scores are for fun and can be faked by someone determined.

If the service is down, the game carries on without it. See
[leaderboard/README.md](leaderboard/README.md) for deploying it and removing
entries.

### Is it safe?

Commands cannot reach the visitor's computer or a server. Networking is off in
the shell, output is added to the page as text and never as HTML, and limits
stop endless loops. Changes to files vanish when the page is reloaded. The
browser's local storage keeps only the unlocked account names and the current
leaderboard run.

## What is where

| Path | What it is |
| --- | --- |
| `index.html` | The page: styles, falling characters and settings |
| `term.bundle.js` | The built terminal. Generated, so do not edit it |
| `terminal/src/ui.js` | Screen, keyboard and login |
| `terminal/src/shell.js` | Session, permissions and extra commands |
| `terminal/src/world.js` | Files, puzzles, hints and art |
| `terminal/src/board.js` | Talks to the leaderboard |
| `leaderboard/` | The Cloudflare Worker |
| `2025/` | The previous site |

The other pages and the `firmware/` folder belong to separate projects.

## Making changes

You need [Node.js](https://nodejs.org). Edit the files in `terminal/src`, then:

```
cd terminal
npm install
npm run build
npm test
```

`npm run build` uses esbuild to write `term.bundle.js`. Commit that file along
with your changes, because GitHub Pages serves it as it is. `npm test` plays
through the puzzles and prints the result for you to read. It does not pass or
fail by itself.

To try it locally, run this in the main folder and open
<http://localhost:8000>:

```
python3 -m http.server 8000
```

The leaderboard only answers bradster.ca, so it will not work from there.

Common changes:

- **A file or puzzle:** add it to `buildWorld()` in `world.js`.
- **A password:** change the hash in `USERS` and the clue that reveals it. For
  root, also change `ROOT_HASH` in `leaderboard/worker.js` and deploy that again.
- **A command:** add it to `commands()` in `shell.js`.
- **Leaderboard off:** empty the `leaderboard` meta tag in `index.html`.

## How it was made

The first version, now at `/2025`, was a hand-written set of about 15 fake
commands. In December 2026 it was rebuilt around just-bash with help from
Claude, Anthropic's AI assistant, then adjusted after feedback from a tester.

just-bash is made by Vercel and used under the Apache 2.0 licence, included as
[terminal/just-bash-LICENSE](terminal/just-bash-LICENSE).
