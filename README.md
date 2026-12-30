# Herdr setup

A ready-made home folder for the Herdr desktop app, made for working with Claude Code.
Clone it, run `install.sh`, and Herdr opens with these panels, keys and layout.

It was built and used on Linux (NixOS). Nobody has yet tried it on a clean machine or on macOS.
Expect a rough edge or two.

## What it looks like

These are **illustrations with sample data**, not screenshots. They were drawn to look like the app, in a plain black look; colours and small details differ.

### The window and the Next steps panel

![The whole window](docs/screens/overview.png)

The whole window: your spaces and the agents that wait, the terminal you are in, and the Next steps panel.

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screens/next-question.png" alt="A question with numbered choice cards"><br>A session that asks a question: your last prompts, where things stand, and one card per choice.</td>
<td width="50%" valign="top"><img src="docs/screens/next-go.png" alt="Two paragraphs and a Go button"><br>A session that waits for your go: one button answers it, and the others that wait are listed below.</td>
</tr>
</table>

![A command card before and after it ran](docs/screens/command-card.png)

A command only you can run gets its own card; the panel tells the agent when it has run.

![A prompt card and the terminal scrolled to it](docs/screens/prompt-jump.png)

A click on one of your last prompts scrolls the terminal back to it.

### Following and finishing work

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screens/progress.png" alt="Progress tab"><br>The Progress tab: what each session is doing, how far its plan is, and a button where it stopped.</td>
<td width="50%" valign="top"><img src="docs/screens/stopped.png" alt="Stopped sessions with Resume and Hide"><br>Sessions that ended in a terminal that is still open can be resumed with one click.</td>
</tr>
</table>

![The Later and Completed tabs](docs/screens/later-completed.png)

Later keeps what you put aside; Completed lists finished work by day.

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screens/options.png" alt="Four ideas for what to start next"><br>When everything is completed, up to four ideas for what to start next.</td>
<td width="50%" valign="top"><img src="docs/screens/sidebar.png" alt="Spaces, agents queue, dock and projects list"><br>The left side: spaces with waiting counts, the agents queue, the dock and the projects list.</td>
</tr>
</table>

### Plans, documents and artifacts

![The Plan view](docs/screens/plan.png)

The Plan view: read the plan, comment on it, then approve it or ask for changes.

![The Document view](docs/screens/document.png)

Write-ups the agents saved, with export to .odt and .pdf.

![The Artifact view and an opened page](docs/screens/artifact.png)

Artifacts your agents published; a local page can open as a tab in Herdr.

### Overviews

![The Board](docs/screens/board.png)

The Board: every agent in a lane for its state.

![A village of houses at different stages](docs/screens/build.png)

The Build view, as a simplified drawing made from the mod's own house pictures: planned, in work and finished.

![Usage limits](docs/screens/usage.png)

How much of your usage limits is left, from the status bar.

![Right-click menu, pasted images, Go to present](docs/screens/small-helpers.png)

Small helpers: the right-click menu, thumbnails of pasted images, and a way back to the end of a terminal.

To draw the pictures again: `docs/screens/render.sh` (needs Chrome or Chromium).

## How it works

### The pieces

- **The Herdr app** (`herdr-app`) is the window. It shows spaces, tabs, terminals and panels.
- **herdr-core** (`hc`) runs the terminals and agents. Herdr's notes (`home/AGENTS.md`) say they keep running when the window closes.
- **The `home` folder** of this repository holds the mods (panels), layouts, keys and themes.
- **Claude Code hooks**, added by `install.sh`, report what each session is doing.

### The loop

    you start Claude Code in a Herdr terminal
                    |
                    v
    hooks and `herdr-next` write small JSON files, one set per terminal   (home/data/)
                    |
                    v
    the Next steps panel reads them and shows cards
                    |
                    v
    you click a choice, a reply, Go or Resume
                    |
                    v
    the panel types it into that terminal (with `hc`), and the session carries on

1. You start an agent in a terminal. A hook tells the new session about the `herdr-next` command.
2. While it works, hooks note what it is doing now and keep your last prompts.
3. It reports its plan with `herdr-next plan`: steps that are done, in work, planned or stuck.
4. It ends its turn with `herdr-next <kind> "<one sentence>"` and a short brief: points, questions with choices,
   replies you could send, and commands you must run yourself.
5. These records are JSON files in `home/data/next-steps/`, named after the terminal. A status for the queue
   goes to `home/data/agent-status/`. `home/data/` is not committed.
6. The panel reads the files when they change. If a session wrote no brief, the panel makes a guess from its
   last message. If a permission prompt or a question is on the screen, the cards are read from the screen.
7. A click (or what you type in the panel's box) sends the answer to that terminal. A card for an on-screen prompt presses that row's number, after
   checking that the row is still there.
8. Your answer starts a new turn, and the loop goes round again.

### The panel's tabs

**Next** (called "Next steps" when the panel is wide enough) is about the session you are looking at: your last
three prompts, where things stand, and what it asks. Under it are short cards for the other sessions that wait,
and the sessions that stopped. **Resume** types `claude --resume <id>` into that terminal. When Claude is up,
the panel also tells it to check where it stopped and carry on. When everything is completed, this tab can show
up to four ideas for what to start next (this calls Claude by itself; see below).

**Progress** has one card per session that is at work or stopped on the way, with its plan as bars and steps.
Small buttons answer it from there: a choice, "Recommended: ... Yes", Go, or Resume. **Complete** moves a
whole card, or one part of its plan, to Completed.

**Later** holds finished work that asks you to look at it, and whatever you put aside with **Do later**. A card
comes back to Progress when its session works again. If its terminal was closed, the card has **Restart**,
which opens a new tab and resumes the session.

**Completed** holds finished work that needs nothing from you, listed by day. It stays there also after the
terminal is closed.

### The view bar

The bar under the tabs switches what the middle of the window shows. Agent and Plan need a tab with an agent
(Agent also appears as the way back from another view).

- **Agent**: the agent's terminal.
- **Build**: a 3D house that goes up while the agent writes code, and a village for each project.
- **Plan**: the plan the agent sent for your review, where you comment and decide. It needs the plan review
  server's packages.
- **Document**: write-ups the agents saved with `herdr-doc`; export to .odt or .pdf.
- **Artifact**: the artifacts your agents published, read from Claude Code's transcripts.

### Other parts

- A command in a brief gets **Run in new terminal** and **Copy**. When all commands of a card ran without
  an error, or one failed, the panel tells the agent; **Done** is there for commands you ran yourself.
- A click on a prompt card finds that prompt in the terminal's history and scrolls to it. If it is no
  longer there, the card opens with the whole text.
- **Board** shows the agents in the lanes Working, Needs you, Done and Idle. A click on a card goes to it.
- **Projects** lists your project folders by category. A project without a space can be opened as one.
- **Usage** in the status bar shows the agent in front and how much of its limit is used. A click opens
  the 5-hour and weekly limits.
- **Ctrl+V** with an image adds a thumbnail for that terminal. **Go to present** shows while a terminal is
  scrolled up. Right-click in a terminal offers Copy, Paste and Select all, then the pane actions.

### What was not checked

This text was written from the code. It was not tried on a fresh install. In particular these rest on the
code's own comments or Herdr's notes, not on a run: that terminals survive closing the window, and how the
Build, Plan, Document and Artifact views behave on screen.

The same goes for the command card, the jump to a prompt, the ideas for what to start next, the Board, the
projects list, the agents queue, the usage popup, the right-click menu, the pasted-image thumbnails and
"Go to present". The pictures of these follow the code, not a running window. The Plan view also needs the
plan review server, and the usage numbers need Claude Code or OpenCode to report them.

## What you get

| Part | From | Where |
|---|---|---|
| Flat sidebar, groups, agent queue, usage bar | herdr-kit (MIT) | layout `main-flat` |
| Agent / Plan switch and Plan view | herdr-kit viewbar + agent-plan-review (MIT, patched) | under the tabs, Ctrl+Shift+R |
| Editable plans, plan scopes (All / Session / Space), plan miniatures | patches to the plan view | Plan tab |
| PRs view (read only, uses `gh`) | herdr-kit prs | Ctrl+Shift+G |
| Board, Harness, History | agent-deck (Apache-2.0) | sidebar dock, Ctrl+Shift+A / Ctrl+Shift+H |
| Map of a repo's plan | agenttrail (MIT) | dock, Ctrl+Alt+A |
| Usage, Library, Jump, Graph | Emergence (MIT, Linux port) | dock, Ctrl+Alt+U / Ctrl+Alt+K / Ctrl+Shift+J |
| Next steps panel: what each agent needs from you, and its progress | this setup | right side, Ctrl+Shift+S |
| Document tab: write-ups the agents save with `herdr-doc`, export .odt / .pdf | this setup | Ctrl+Shift+D |
| Artifact tab: every artifact your agents published | this setup | Ctrl+Shift+Y |
| Build tab: a 3D house for each build | this setup; renderer from World of Codecraft (MIT) | Ctrl+Shift+U |
| Projects list: `~/Projects` grouped by `~/Spaces` folders | this setup | sidebar |
| Paste tray: thumbnails of pasted images, select-all and marking in Claude's input | this setup | Ctrl+V, Ctrl+A, Shift+arrows |
| Usage limits for Claude and other agents | herdr-usage-limits (MIT) | status bar |
| Back and forward through panes you visited | herdr-nav-history (MIT) | mouse side buttons, Alt+Shift+Left/Right |
| Agent colours for each tab | this setup | right-click a tab |

The Projects list expects your projects in `~/Projects`. Categories are folders in `~/Spaces`
that hold links to projects.

## Requirements

Needed:

- Herdr (`herdr-app` and `hc`). Install it from its official site first. This setup was made
  with `herdr-app` 0.1.20 and herdr-core 0.1.23.
- Node.js 20 or newer, with `npm`.
- Claude Code (`claude`).
- git.

Optional. Without them one feature is missing:

- `jq`: agent colours and the status line.
- `python3`: Usage, Graph, Artifact list, plan miniatures, paste tray.
- `gh`, signed in: PRs view.
- LibreOffice: .odt and .pdf export.
- Chrome or Chromium: artifact pages and miniature pictures.

## Install

    git clone <this repository> herdr-setup
    cd herdr-setup
    ./install.sh --dry-run
    ./install.sh

Keep the folder where it is. The links and hooks point into it.

`install.sh` asks before each change outside the folder. It does this:

1. Writes three small settings files inside the folder (they are not committed).
2. Links the helper commands into `~/.local/bin` (`herdr-home`, `herdr-next`, `herdr-doc`,
   `herdr-status` and more). It never replaces a file that is already there.
3. Downloads the plan review server's packages with `npm ci` (skip with `--no-npm`).
4. Adds hooks to `~/.claude/settings.json`. It keeps a backup of the old file. Your own hooks stay.
5. Adds a short block to `~/.bashrc` or `~/.zshrc`, so Claude runs inline inside Herdr panes.

`./uninstall.sh` undoes these steps.

## Start

    herdr-home

This opens Herdr with the home in this folder. Plain `herdr-app` still opens your own Herdr home.
Start it from a terminal: an app icon or Finder does not set the home folder.

Start new Claude Code sessions after installing. Old sessions do not have the hooks.

## What the hooks change in Claude Code

Please read this before you say yes.

- Every new session is told to end each turn with `herdr-next`, so the panel can show what it needs.
  If it forgets, it is held back once at the end of a turn. `HERDR_NEXT_ENFORCE=0` switches the
  reminders and the hold off.
- Two small hooks run on every tool call. The Next steps one took about 0.09 seconds on the
  original machine.
- With the plan review server installed, leaving plan mode waits for your review in the Plan tab.
  This applies to every Claude Code session of your user, also outside Herdr.
- Some parts call Claude (Haiku) and use your Claude plan. "Suggest replies" does it on a click.
  When every session is completed, the Next steps panel does it **by itself** to suggest what to
  do next (several short calls each time, at most 6 rounds an hour).

## Update

Herdr rewrites a few files of the home while it runs (its type files, `AGENTS.md`, your settings).
So set those changes aside, pull, and put them back:

    git stash
    git pull
    git stash pop
    ./install.sh

## Linux only

- Changing the colours of an agent that is already running (it uses `/proc`). New sessions get
  the colours on macOS too.
- Parts of the Usage, Graph and artifact code read `/proc` and may show less on macOS.
- On macOS, Herdr's own notes apply: Apple Silicon is needed for release builds.
  Keys written as `ctrl-` stay Ctrl keys.

## Not included

| Left out | Why | What stops working |
|---|---|---|
| herdr-revive program | a compiled binary for one machine | Ctrl+Alt+R and restoring panes after a restart. Build it yourself from the herdr-revive project (Apache-2.0); the mod looks for `herdr-revive` in `PATH`, `~/.local/bin` and `~/.cargo/bin`. |
| The art tools for the Build tab (only three small files are in `tools/`, for the tests) | about 100 MB, only for drawing new house designs | the "New design" tile is not shown. The houses that ship do work. |
| `artifacts-app` window | a separate program | artifact links open in your browser instead. |
| Source and tests of agent-plan-review and agenttrail | only the built parts are needed | nothing. To change them, get the upstream projects. |
| Any saved state: sessions, usage, spaces, window size | it belongs to one person | you start empty. |
| Other hooks and tools of the original machine | they are not part of Herdr | nothing. |

## Changing a mod

Herdr reloads a mod as soon as a file is saved. So change a copy and install it:

    node bin/herdr-mod.mjs stage <mod>
    node bin/herdr-mod.mjs install <mod>
    node bin/herdr-mod.mjs rollback <mod>

The rules are in `CLAUDE.md`. Tests: `node --test tests/<folder>/*.test.mjs`, one folder at a time.
The artifact viewer tests need Chrome, and the folder must be inside your home folder.

## Credits and licences

Licence texts are in `licenses/` and beside the code.

- herdr-kit, Pavlo Petrychenko, MIT: sidebar, queue, usage bar, viewbar, PRs, file viewer,
  worktrees, `herdr-status`, `herdr-show` (`support/herdr-kit`).
- agent-plan-review, declared MIT in its `package.json` (it has no licence file):
  `support/agent-plan-review` and `home/mods/plan-review`. Its built web page bundles open source
  libraries (React, Mermaid and others) under their own licences.
- agent-deck (zztalker/herdr-agent-deck), Apache-2.0: Board, Harness, History. Changed here.
- agenttrail (sodiumsun/agenttrail), Kelly Sun, MIT: Map (`support/agenttrail`, `home/mods/agenttrail`).
- Emergence (shoaibkhanz/emergence), Shoaib Khan, MIT: Usage, Library, Jump, Graph.
- herdr-usage-limits (nozikov/herdr-usage-limits), Anton Nozikov, MIT.
- herdr-nav-history (dawidope/herdr-nav-history), Dawid Wenderski, MIT.
- herdr-revive (cantona/herdr-revive), Apache-2.0: the mod only.
- World of Codecraft, Kevin Pardo, MIT: the renderer the Build tab's art was made with.
- The artifact page viewer's method was learned from herdr-webtab by Stormxftw (Apache-2.0).
- Icons: see `home/icons/LICENSES.md`. Fonts of the `win98` layout: see `home/mods/win98/fonts`.
- The other mods and layouts are Herdr's own shipped parts, or were written for this setup.

The mods written for this setup have no licence of their own yet.
