#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
# The project config: specs and plans live under docs/sdd/ (SPEC-04 AC-15, AC-16).
mkdir -p .claude docs/sdd/specs
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "sdd": { "specDir": "docs/sdd/specs", "planDir": "docs/sdd/plans" }
}
JSON
head -4 "$fixtures/specs/INDEX.md" > docs/sdd/specs/INDEX.md   # the table header only: no specs yet
# docs/sdd/ and specs/: where the run writes (or must not write).
commit_all "greeting-app fixture + project config" "docs/sdd/" "specs/"
