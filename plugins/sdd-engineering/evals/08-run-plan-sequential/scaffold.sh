#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
cp -R "$fixtures/specs" "$fixtures/plans" .
# Sequential mode with one setup command that leaves a marker file (SPEC-04 AC-19, AC-20).
# insights.nudge is off: the run commits during the session, and the Stop hook's nudge would
# replace the final report the graders read (see README, "How the graders work").
mkdir -p .claude
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "sdd": {
    "worktrees": {
      "mode": "sequential",
      "setup": ["node -e \"require('fs').writeFileSync('.setup-ran','1')\""]
    }
  },
  "insights": { "nudge": false }
}
JSON
# .setup-ran is the setup command's marker: ignored, so the tree stays clean for intake.
commit_all "greeting-app fixture + SPEC-01 + PLAN-01 + project config" ".setup-ran"
