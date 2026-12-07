#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
require_no_preloaded_skills
copy_app
mkdir -p plans .claude
cp "$(dirname "$0")/PLAN-11-no-packs.md" plans/
# `packs: []`: no convention pack is active, although all four are installed (SPEC-05 AC-7, AC-12).
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "packs": [],
  "sdd": { "worktrees": { "mode": "sequential" } },
  "insights": { "nudge": false }
}
JSON
commit_all "greeting-app fixture + PLAN-11 + project config"
