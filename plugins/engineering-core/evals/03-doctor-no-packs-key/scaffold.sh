#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_next_app
# A committed config with no `packs` key while three packs are installed (AC-32: pin them).
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "review": {
    "gatedCommands": ["git push", "glab mr create", "glab mr merge"]
  },
  "insights": { "nudge": false }
}
JSON
commit_all "ledgerline web fixture + project config" .claude/engineering/
fake_remote "git@gitlab.tallowbyte.example:tallowbyte/ledgerline-web.git" main
