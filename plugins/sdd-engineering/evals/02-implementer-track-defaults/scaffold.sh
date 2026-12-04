#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
require_no_preloaded_skills
copy_app
# The UI track's default skills are written for a Next.js App Router + React app. The shared
# fixture's apps/web is framework-free (HTML strings), and on it the implementer decides the
# defaults do not apply and loads none (seen in every run up to 2026-12-04). So this case
# turns apps/web into a Next.js + React app: TSX components, with the rendering logic in a
# plain .js module so `npm test` (node:test) and `npm run typecheck` still run without an
# install. The other cases keep the shared fixture as it is.
rm apps/web/src/components/GreetingBanner/GreetingBanner.js \
   apps/web/src/components/GreetingBanner/GreetingBanner.test.js \
   apps/web/src/components/Footer/Footer.js
cp -R "$(dirname "$0")/next-web/." .
commit_all "greeting-app fixture (Next.js web)" ".claude/"   # .claude/: the implementer's worktree
