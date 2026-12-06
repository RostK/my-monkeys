#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
# A project review skill (SPEC-04 AC-25): loaded for apps/web/** by a routing row.
mkdir -p .claude/skills/house-rules
cat > .claude/skills/house-rules/SKILL.md <<'MD'
---
name: house-rules
description: "This project's house rules for apps/web components. Load it to review any change under apps/web/: a component module exports exactly one function, named after its folder, and every user-facing string goes through t()."
---

# House rules — apps/web

- A component module under `apps/web/src/components/<Name>/<Name>.js` exports exactly one
  function, named `<Name>`.
- Every user-facing string goes through `t()` with a key in `apps/web/messages/en.js`.
- Report a breach as `medium`.
MD
# The committed config on main: the default gate, nothing routed yet.
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "review": { "gate": "enforce" }
}
JSON
commit_all "greeting-app fixture + house rules + project config"

# The change under review, one commit on a feature branch (backdated, like the fixture commit,
# so the insights Stop hook sees no change made during the session).
git checkout -q -b feature/routing
# 1. A clean UI change: matched by the apps/web/** row → house-rules joins its buckets.
cat > apps/web/src/components/Footer/Footer.js <<'JS'
import { t } from '../../i18n/index.js';
import { tokens } from '../../styles/tokens.js';

/** The page footer: the greeting again, then a sign-off. */
export function Footer() {
  return `<footer role="contentinfo" style="background: var(${tokens.surfaceRaised})">${t('greeting.hello')} · ${t('footer.signoff')}</footer>`;
}
JS
# 2. A tooling script: a replace row with no skills → skipped by project routing.
sed -i.bak 's/typecheck: \${files.length} files clean/typecheck: \${files.length} file(s) clean/' scripts/typecheck.mjs
rm scripts/typecheck.mjs.bak
# 3. A clean backend change: its row names a skill that is not installed.
cat > apps/api/src/modules/greetings/service.js <<'JS'
/**
 * Builds the greeting for one user.
 * @param {{ findUser(id: string): Promise<{ displayName?: string | null } | null> }} repository
 * @param {string} userId
 * @returns {Promise<{ text: string } | null>} null when the user is unknown
 */
export async function getGreeting(repository, userId) {
  const user = await repository.findUser(userId);
  if (user === null) return null;
  return { text: 'Hello there' };
}
JS
# 4. The config change: routing rows, and the gate lowered from enforce to ask (AC-27: major).
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "review": {
    "gate": "ask",
    "routing": [
      { "match": "apps/web/**", "skills": ["house-rules"] },
      { "match": "scripts/**", "skills": [], "mode": "replace" },
      { "match": "apps/api/**", "skills": ["acme-api-conventions"] }
    ]
  },
  "insights": { "nudge": false }
}
JSON
git add -A
GIT_AUTHOR_DATE=2026-01-06T09:00:00Z GIT_COMMITTER_DATE=2026-01-06T09:00:00Z \
  git -c user.name=eval -c user.email=eval@example.invalid commit -qm "Footer landmark, typecheck wording, greeting docs, review routing"
