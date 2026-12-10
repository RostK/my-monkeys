#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_next_app
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "packs": ["react-next-pack", "typescript-pack", "zod-pack"],
  "review": {
    "gatedCommands": ["git push", "glab mr create", "glab mr merge"]
  },
  "insights": { "nudge": false }
}
JSON
# An accepted gap whose technology the project no longer uses (AC-38: removable).
mkdir -p .claude/engineering
cat > .claude/engineering/accepted-gaps.json <<'JSON'
{
  "accepted": [
    { "id": "cypress", "reason": "The old Cypress suite is frozen; nobody changes it.", "acceptedAt": "2025-11-20" }
  ]
}
JSON
commit_all "ledgerline web fixture + project config + accepted gaps"
fake_remote "git@gitlab.tallowbyte.example:tallowbyte/ledgerline-web.git" main
