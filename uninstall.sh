#!/bin/sh
# Undoes what install.sh did. Same options: --dry-run, --yes.
set -eu
REPO=$(cd "$(dirname "$0")" && pwd)
command -v node >/dev/null 2>&1 || { echo "uninstall.sh needs node" >&2; exit 1; }
exec node "$REPO/support/setup.mjs" uninstall "$@"
