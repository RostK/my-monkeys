#!/usr/bin/env bash
# Copies the eval seam (fixtures/seam/) to <dest-dir>, outside this repository, and gives the
# stored upstream directory its real name there: playwright-skill-bundle/dot-claude becomes
# playwright-skill-bundle/.claude (D-17's refusal case). The repository holds no directory named
# .claude under evals/, so neither a session here nor a project with the plugin installed can
# load the nested fixture skill. Prints the absolute path to export as ENGINEERING_SETUP_FIXTURES
# (Windows-style under Git Bash).
# Usage: bash plugins/engineering-core/evals/fixtures/prepare-seam.sh <dest-dir>
set -euo pipefail
if [ $# -ne 1 ] || [ -z "$1" ]; then
  echo "usage: prepare-seam.sh <dest-dir>" >&2
  exit 2
fi
src="$(cd "$(dirname "${BASH_SOURCE[0]}")/seam" && pwd)"
dest="$1"
if [ -e "$dest" ] && [ -n "$(ls -A "$dest" 2>/dev/null)" ]; then
  echo "prepare-seam.sh: $dest exists and is not empty" >&2
  exit 1
fi
mkdir -p "$dest"
cp -R "$src/." "$dest/"
mv "$dest/upstream/playwright-skill-bundle/dot-claude" "$dest/upstream/playwright-skill-bundle/.claude"
cd "$dest" && (pwd -W 2>/dev/null || pwd)
