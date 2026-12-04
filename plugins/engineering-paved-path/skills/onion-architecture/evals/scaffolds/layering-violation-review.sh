#!/usr/bin/env bash
set -euo pipefail
# The eval runner runs this in a fresh repository (one empty, backdated commit on main).
# It commits fixtures/items-api on main, backdated so engineering-paved-path's insights Stop
# hook sees no change made during the session. The second handler in
# api/src/modules/items/routes.ts queries Drizzle, constructs the GitHub adapter with a token
# from process.env, and returns the raw row; the first handler is the correct pattern.
fixtures="$(cd "$(dirname "$0")/../fixtures" && pwd)"
cp -R "$fixtures/items-api/." .
# A Windows checkout has CRLF fixtures; commit them as LF, as on every other platform.
find . -path ./.git -prune -o -type f -print0 | xargs -0 sed -i 's/\r$//'
git -c core.autocrlf=false add -A
GIT_AUTHOR_DATE=2026-01-05T10:00:00Z GIT_COMMITTER_DATE=2026-01-05T10:00:00Z \
  git -c user.name=eval -c user.email=eval@example.invalid commit -qm "items api"
