#!/usr/bin/env sh
# Build the site for GitHub Pages (a project site served from /<repo>/).
#   PAGES_BASE  sub-path the site is served from   (default /latex-emulator/)
#   PAGES_OUT   staging root                         (default .pages)
#   UPLIFT_DIR  agentic-uplift's cockpit, served at uplift/ (default none)
#   FEEDS_DIR   the public feeds, served at feeds/ (default none)
#   DICTATION_DIR  the speech model, served at dictation/ (default none)
# The deployable artifact is $PAGES_OUT$PAGES_BASE. A copy of 404.html is also
# placed at the staging root so `serve $PAGES_OUT` behaves like Pages locally.
set -eu
cd "$(dirname "$0")/.."
BASE="${PAGES_BASE:-/latex-emulator/}"
OUT="${PAGES_OUT:-.pages}"
SITE="$OUT$BASE"

rm -rf "$OUT"
npx vite build --base "$BASE" --outDir "$SITE" --emptyOutDir
# The Zotero plugin and its update manifest, served from zotero/ (ADR 0024).
node scripts/build-zotero-plugin.ts "$SITE"
# The local MCP bridge for agents, served from bridge/ (ADR 0055).
node scripts/build-bridge.ts "$SITE"
# Offline support: the build's file list into sw.js (ADR 0021).
node scripts/precache.ts "$SITE"
# The embeddable components, for other pages on this origin and for hosts to
# copy (docs/embedding.md). Built after the precache list: the app doesn't
# use them, so visitors don't download them.
npx vite build -c vite.embed.config.ts --outDir "$SITE/embed" --emptyOutDir
# The agent-readiness cockpit (ADR 0042). After the precache list too: sw.js
# leaves uplift/ to the network.
if [ -n "${UPLIFT_DIR:-}" ]; then
  mkdir -p "$SITE/uplift"
  cp -R "$UPLIFT_DIR/." "$SITE/uplift/"
fi
# The public feeds (ADR 0068), likewise: a new day's feeds must not look like
# a new release of the app.
if [ -n "${FEEDS_DIR:-}" ]; then
  mkdir -p "$SITE/feeds"
  cp "$FEEDS_DIR"/*.json "$SITE/feeds/"
fi
# The speech model (ADR 0085), likewise: only those who dictate download it.
if [ -n "${DICTATION_DIR:-}" ]; then
  mkdir -p "$SITE/dictation"
  cp "$DICTATION_DIR"/* "$SITE/dictation/"
fi
# SPA fallback: Pages serves 404.html for unknown paths; with an absolute
# base it can be the app itself, and the router shows the right page.
cp "$SITE/index.html" "$SITE/404.html"
touch "$SITE/.nojekyll"
cp "$SITE/404.html" "$OUT/404.html"
echo "Pages site built in $SITE"
