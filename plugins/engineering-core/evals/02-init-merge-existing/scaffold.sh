#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_next_app
commit_all "ledgerline web fixture" .claude/engineering.json .claude/engineering/
fake_remote "git@gitlab.tallowbyte.example:tallowbyte/ledgerline-web.git" main
# A config a person wrote by hand, kept out of git (excluded above) so the insights Stop hook
# does not count init's edit as a change. The remote's default branch is main; the person set
# develop. The sdd section holds a hand-set mode and no setup.
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "review": {
    "baseBranch": "develop",
    "gate": "enforce"
  },
  "sdd": {
    "worktrees": { "mode": "sequential" }
  }
}
JSON
