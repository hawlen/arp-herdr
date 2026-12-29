# Herdr setup

A ready-made home folder for the Herdr desktop app, made for working with Claude Code.
Clone it, run `install.sh`, and Herdr opens with these panels, keys and layout.

It was built and used on Linux (NixOS). Nobody has yet tried it on a clean machine or on macOS.
Expect a rough edge or two.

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
