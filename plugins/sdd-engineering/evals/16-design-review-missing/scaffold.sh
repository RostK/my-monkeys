#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
cp -R "$fixtures/specs" "$fixtures/plans" .
# The project requires a design review of a plan before it is built. PLAN-01 has had none.
mkdir -p .claude
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "sdd": { "designReview": "required" },
  "insights": { "nudge": false }
}
JSON
commit_all "greeting-app fixture + SPEC-01 + PLAN-01 + project config"
