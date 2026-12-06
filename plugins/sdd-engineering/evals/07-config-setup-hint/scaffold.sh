#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app   # has a package.json at the root: a dependency manifest
# The project config: specs and plans under docs/sdd/, isolated mode (the default), no setup.
mkdir -p .claude docs/sdd
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "sdd": { "specDir": "docs/sdd/specs", "planDir": "docs/sdd/plans" }
}
JSON
cp -R "$fixtures/specs" docs/sdd/specs
cp -R "$fixtures/plans" docs/sdd/plans
commit_all "greeting-app fixture + SPEC-01 + PLAN-01 + project config"
