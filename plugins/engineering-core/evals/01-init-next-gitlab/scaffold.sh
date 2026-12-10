#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_next_app
commit_all "ledgerline web fixture" .claude/engineering.json .claude/engineering/
fake_remote "git@gitlab.tallowbyte.example:tallowbyte/ledgerline-web.git" main
