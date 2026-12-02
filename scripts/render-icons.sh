#!/usr/bin/env bash
# Renders icons/icon.svg to the PNG sizes Chrome extensions require,
# using headless Google Chrome (no extra dependencies).
# Override the Chrome binary with CHROME_PATH.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CHROME="${CHROME_PATH:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
SVG="$ROOT/icons/icon.svg"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

for size in 16 32 48 128; do
  html="$TMP/icon-$size.html"
  printf '<!doctype html><html><body style="margin:0;background:transparent"><img src="file://%s" width="%d" height="%d" style="display:block"></body></html>' \
    "$SVG" "$size" "$size" > "$html"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars \
    --user-data-dir="$TMP/profile" \
    --default-background-color=00000000 \
    --window-size="$size,$size" \
    --screenshot="$ROOT/icons/icon-$size.png" \
    "file://$html" >/dev/null 2>&1
  echo "icons/icon-$size.png"
done
