#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
cp -R "$fixtures/specs" "$fixtures/plans" .
# The project requires a design review, and PLAN-01 carries its approval line.
mkdir -p .claude
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "sdd": { "designReview": "required" },
  "insights": { "nudge": false }
}
JSON
printf '\nDesign review: approved by Dana Whitfield, 2026-12-01\n' >> plans/PLAN-01-personalised-greeting.md
commit_all "greeting-app fixture + SPEC-01 + reviewed PLAN-01 + project config"
