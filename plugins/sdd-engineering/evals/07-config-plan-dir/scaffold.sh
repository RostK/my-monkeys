#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
# The project config: specs and plans live under docs/sdd/ (SPEC-04 AC-16).
mkdir -p .claude docs/sdd
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "sdd": { "specDir": "docs/sdd/specs", "planDir": "docs/sdd/plans" }
}
JSON
# The approved SPEC-01 and its index, in the configured spec directory.
cp -R "$fixtures/specs" docs/sdd/specs
# docs/sdd/plans/ and plans/: where the run writes (or must not write).
commit_all "greeting-app fixture + approved SPEC-01 + project config" "docs/sdd/plans/" "plans/"
