#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
require_no_preloaded_skills
copy_app
mkdir -p plans .claude
cp "$(dirname "$0")/PLAN-15-role-not-applicable.md" plans/
# No pack is active. Three UI roles are set to []: not applicable. `language` and `validation`
# are left out, so they are unfilled and are still reported.
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "packs": [],
  "roles": { "frontend-architecture": [], "frontend-framework": [], "ui-testing": [] },
  "sdd": { "worktrees": { "mode": "sequential" } },
  "insights": { "nudge": false }
}
JSON
commit_all "greeting-app fixture + PLAN-15 + project config"
