#!/bin/sh
# Sets this Herdr setup up for your user. Run it again after every `git pull`.
#   ./install.sh             asks before each change outside this folder
#   ./install.sh --dry-run   only says what it would do, changes nothing
#   ./install.sh --yes       answers yes to every question
#   ./install.sh --no-npm    does not download the plan review server's packages
# The work after the checks is in support/setup.mjs.
set -eu
REPO=$(cd "$(dirname "$0")" && pwd)
dry=0
for a in "$@"; do [ "$a" = --dry-run ] && dry=1; done
PATH="$PATH:$HOME/.local/bin"
missing=0
need() { # command, where to get it
  if command -v "$1" >/dev/null 2>&1; then echo "  found    $1"; else echo "  MISSING  $1: $2"; missing=1; fi
}
want() {
  if command -v "$1" >/dev/null 2>&1; then echo "  found    $1"; else echo "  absent   $1 (optional): $2"; fi
}
echo "Checking requirements"
need herdr-app "install Herdr from its official site first"
need hc "herdr-core, which comes with Herdr: install Herdr from its official site first"
need node "install Node.js 20 or newer (your package manager, or the Node.js site)"
need claude "install Claude Code (see Anthropic's documentation)"
need git "install git with your package manager"
want jq "needed for the agent colours and the status line"
want python3 "needed for the Usage, Artifact and Graph panels and the image tray"
want gh "needed for the PRs view"
want soffice "LibreOffice: needed for .odt/.pdf export in the Document tab"
want google-chrome "Chrome or Chromium: needed for artifact pages and previews"
if [ "$missing" = 1 ]; then
  if [ "$dry" = 1 ]; then echo "(dry run: going on although something is missing)"; else echo "Install what is missing, then run this again." >&2; exit 1; fi
fi
command -v node >/dev/null 2>&1 || exit 1
exec node "$REPO/support/setup.mjs" install "$@"
