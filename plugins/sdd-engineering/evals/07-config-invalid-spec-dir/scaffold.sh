#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
# A broken project config: sdd.specDir has the wrong type (SPEC-04 AC-9, AC-10).
mkdir -p .claude
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "sdd": { "specDir": 7 }
}
JSON
# specs/ and docs/: where a run that ignored the problem would write.
commit_all "greeting-app fixture + broken project config" "specs/" "docs/"
