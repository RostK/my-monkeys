#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
# The project runs the planner on another model than its definition names (opus).
mkdir -p .claude
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "agents": { "implementation-planner": { "model": "sonnet" } }
}
JSON
# The approved SPEC-01 and its index, in the default spec directory.
cp -R "$fixtures/specs" specs
# plans/: where the run writes.
commit_all "greeting-app fixture + approved SPEC-01 + project config" "plans/"
