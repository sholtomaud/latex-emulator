#!/usr/bin/env sh
# Compile every project folder in <dir> (from scripts/export-projects.ts) the
# way a LaTeX user would, and fail if any of them doesn't build cleanly:
#   scripts/check-projects.sh <dir>
# pdflatex, then bibtex when the document has a \bibliography, then pdflatex
# twice. A folder fails on a LaTeX or BibTeX error, a missing file, or an
# undefined citation or reference. Needs TeX Live (ADR 0015, phase A).
#
# An arXiv package (arxiv-<name>/, ADR 0037) brings its .bbl, so bibtex isn't
# run on it, as arXiv wouldn't. The .bbl must be the one real bibtex writes
# for <name>/, byte for byte. bibtex reads the styles the app ships
# (src/assets/bst), because another TeX Live's can be another version.
set -eu
DIR="$1"
BSTINPUTS="$(cd "$(dirname "$0")/../src/assets/bst" && pwd):"
export BSTINPUTS
failed=0
for project in "$DIR"/*/; do
  name=$(basename "$project")
  tex="$name.tex"
  log="$project/$name.log"
  latex() {
    (cd "$project" && pdflatex -interaction=nonstopmode -halt-on-error "$tex" >/dev/null)
  }
  if ! latex; then
    echo "✗ $name: pdflatex failed"
    grep -A3 '^!' "$log" | head -20 || true
    failed=1
    continue
  fi
  if [ -f "$project/$name.bbl" ]; then
    : # arXiv uses the package's own .bbl
  elif grep -q '\\bibdata' "$project/$name.aux"; then
    if ! (cd "$project" && bibtex "$name" >/dev/null); then
      echo "✗ $name: bibtex failed"
      cat "$project/$name.blg"
      failed=1
      continue
    fi
  fi
  if ! latex || ! latex; then
    echo "✗ $name: pdflatex failed"
    grep -A3 '^!' "$log" | head -20 || true
    failed=1
    continue
  fi
  if grep -E "(Citation|Reference) .* undefined|There were undefined|File .* not found" "$log"; then
    echo "✗ $name: undefined citations or references, or a missing file"
    failed=1
    continue
  fi
  echo "✓ $name"
done
# After the loop: bibtex has now written every project's own .bbl.
for bbl in "$DIR"/arxiv-*/*.bbl; do
  [ -f "$bbl" ] || continue
  name=$(basename "$bbl" .bbl)
  real="$DIR/${name#arxiv-}/${name#arxiv-}.bbl"
  if cmp "$bbl" "$real"; then
    echo "✓ $name.bbl is what bibtex writes"
  else
    echo "✗ $name.bbl differs from bibtex's"
    failed=1
  fi
done
exit $failed
