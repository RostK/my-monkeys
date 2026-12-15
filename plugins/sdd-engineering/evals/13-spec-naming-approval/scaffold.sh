#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
# The project names a spec T<NN>-<slug>.md, keeps no index, and approves specs itself.
mkdir -p .claude
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "sdd": { "specFileName": "T{id}-{slug}.md", "specIndex": false, "specApproval": "user" }
}
JSON
# specs/: where the run writes.
commit_all "greeting-app fixture + project config" "specs/"
