#!/bin/sh
# Renders the illustrations (docs/screens/src/*.html, invented sample data) to PNG, 1600 px wide.
# One headless Chrome at a time; each one ends after its picture. CHROME=<program> picks another browser.
set -eu
DIR=$(cd "$(dirname "$0")" && pwd)
CHROME=${CHROME:-$(command -v google-chrome-stable || command -v google-chrome || command -v chromium || true)}
[ -n "$CHROME" ] || { echo "render.sh: no Chrome or Chromium found" >&2; exit 1; }
PROFILE=$(mktemp -d)
trap 'rm -rf "$PROFILE"' EXIT
shot() { # name, height in CSS px (width is 800, scale 2)
  "$CHROME" --headless=new --disable-gpu --no-first-run --user-data-dir="$PROFILE" --hide-scrollbars \
    --force-device-scale-factor=2 --window-size="800,$2" --screenshot="$DIR/$1.png" "file://$DIR/src/$1.html" >/dev/null 2>&1
  echo "$1.png"
}
shot overview 538
shot next-question 1745
shot next-go 1296
shot progress 1406
shot stopped 862
shot later-completed 527
shot command-card 452
shot options 1097
shot plan 503
shot document 500
shot artifact 589
shot board 325
shot build 468
shot sidebar 913
shot usage 642
shot prompt-jump 494
shot small-helpers 331
