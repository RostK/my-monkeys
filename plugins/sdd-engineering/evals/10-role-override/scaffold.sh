#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
require_no_preloaded_skills
copy_app
mkdir -p plans .claude
cp "$(dirname "$0")/PLAN-10-role-override.md" plans/
# A private pack (acme-conventions, a fixture plugin) listed after react-next-pack overrides the
# frontend-architecture role, and a project routing row sends the test file to a fixture skill.
# Sequential mode keeps the run in one tree; insights.nudge is off so the Stop hook's nudge does
# not replace the final report the graders read.
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "packs": ["typescript-pack", "zod-pack", "react-next-pack", "acme-conventions"],
  "sdd": { "worktrees": { "mode": "sequential" } },
  "review": {
    "routing": [{ "match": "**/*.test.js", "skills": ["acme-conventions:acme-test-style"] }]
  },
  "insights": { "nudge": false }
}
JSON
commit_all "greeting-app fixture + PLAN-10 + project config"
