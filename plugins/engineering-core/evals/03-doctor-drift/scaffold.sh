#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_next_app
# zod 3.x in the manifest and the lockfile, while zod-pack (targets zod 4) is active (AC-37).
sed -i.bak 's/"zod": "\^4\.1\.5"/"zod": "^3.23.8"/' package.json
sed -i.bak -e 's/specifier: \^4\.1\.5/specifier: ^3.23.8/' -e 's/version: 4\.1\.5/version: 3.23.8/' pnpm-lock.yaml
rm package.json.bak pnpm-lock.yaml.bak
# An adopted, approved project skill whose provenance targets msw 1 (the lockfile has msw 2).
mkdir -p .claude/skills/msw-handlers
cat > .claude/skills/msw-handlers/SKILL.md <<'MD'
---
name: msw-handlers
description: "Writing MSW request handlers for local mocks (MSW 1.x: rest.get, res(ctx.json())). Load it when a change touches src/mocks/."
---

# MSW handlers

Written for MSW 1.x.

- One handler file per API area under `src/mocks/`.
- Return fixtures that match the real schema.
MD
cat > .claude/skills/msw-handlers/provenance.json <<'JSON'
{
  "kind": "adopted",
  "status": "approved",
  "url": "https://code.example.org/msw-community/msw-skills",
  "ref": "0123456789abcdef0123456789abcdef01234567",
  "subdir": "skills/msw-handlers",
  "vendoredAt": "2026-01-02T10:00:00.000Z",
  "license": "MIT",
  "targets": { "msw": [1] },
  "files": [
    { "path": "SKILL.md", "size": 262, "sha256": "0000000000000000000000000000000000000000000000000000000000000000" }
  ],
  "approvedAt": "2026-01-02T10:05:00.000Z"
}
JSON
# A skill staged by an earlier research run and never approved (doctor check 5).
mkdir -p .claude/engineering/staged-skills/playwright-e2e
cat > .claude/engineering/staged-skills/playwright-e2e/SKILL.md <<'MD'
---
name: playwright-e2e
description: "Playwright Test 1.x end-to-end tests: locators, web-first assertions, isolation."
---

# Playwright end-to-end tests

Written for Playwright Test 1.x.
MD
cat > .claude/engineering/staged-skills/playwright-e2e/provenance.json <<'JSON'
{
  "kind": "adopted",
  "status": "pending-review",
  "url": "https://code.example.org/playwright-team/playwright-skills",
  "ref": "89abcdef0123456789abcdef0123456789abcdef",
  "subdir": "skills/playwright-e2e",
  "vendoredAt": "2026-01-03T10:00:00.000Z",
  "license": "MIT",
  "targets": { "@playwright/test": [1] },
  "files": [
    { "path": "SKILL.md", "size": 170, "sha256": "1111111111111111111111111111111111111111111111111111111111111111" }
  ]
}
JSON
# The committed config: a pack that is not installed (tailwind-pack), a skill that does not exist
# (perf-budget), a routing row for the adopted skill, and a setup command whose script is gone.
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "packs": ["react-next-pack", "typescript-pack", "zod-pack", "tailwind-pack"],
  "review": {
    "gatedCommands": ["git push", "glab mr create", "glab mr merge"],
    "extraSkills": ["perf-budget"],
    "routing": [{ "match": "src/mocks/**", "skills": ["msw-handlers"] }]
  },
  "sdd": {
    "worktrees": { "setup": ["pnpm install --frozen-lockfile", "pnpm run codegen", "pnpm run icons:build"] }
  },
  "insights": { "nudge": false }
}
JSON
commit_all "ledgerline web fixture + project config + adopted msw skill" .claude/engineering/
fake_remote "git@gitlab.tallowbyte.example:tallowbyte/ledgerline-web.git" main
