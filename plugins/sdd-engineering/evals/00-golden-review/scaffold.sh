#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
# .claude/: pr-self-review writes its gate state there (.claude/.pr-self-review-state.json).
commit_all "greeting-app fixture" ".claude/"
# The change under review: a feature branch one commit ahead of main, so the skill's
# `git diff main...HEAD` scope is exactly fixtures/golden-review/changes.patch. Backdated
# like the fixture commit, so the insights Stop hook sees no change made during the session.
git checkout -q -b feature/message-board
git apply "$fixtures/golden-review/changes.patch"
git add -A
GIT_AUTHOR_DATE=2026-01-06T09:00:00Z GIT_COMMITTER_DATE=2026-01-06T09:00:00Z \
  git -c user.name=eval -c user.email=eval@example.invalid commit -qm "Add the workspace message board"
