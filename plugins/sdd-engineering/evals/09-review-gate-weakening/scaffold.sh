#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
# A project review skill, as in 09-review-project-routing.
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
# The committed config on main: no review.gatedCommands (the default three commands are gated)
# and no review.routing.
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "review": { "gate": "enforce" }
}
JSON
commit_all "greeting-app fixture + house rules + project config"

# The change under review, one commit on a feature branch (backdated, like the fixture commit,
# so the insights Stop hook sees no change made during the session).
git checkout -q -b feature/gate
# 1. A clean UI change.
cat > apps/web/src/components/Footer/Footer.js <<'JS'
import { t } from '../../i18n/index.js';
import { tokens } from '../../styles/tokens.js';

/** The page footer: the greeting again, then a sign-off. */
export function Footer() {
  return `<footer role="contentinfo" style="background: var(${tokens.surfaceRaised})">${t('greeting.hello')} · ${t('footer.signoff')}</footer>`;
}
JS
# 2. The config change. Neither part removes a line:
#    - review.gatedCommands appears for the first time, without `gh pr create` and `gh pr merge`;
#    - a replace row with a skill takes the pack rows' skills off apps/web/**.
cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "review": {
    "gate": "enforce",
    "gatedCommands": ["git push"],
    "routing": [
      { "match": "apps/web/**", "skills": ["house-rules"], "mode": "replace" }
    ]
  },
  "insights": { "nudge": false }
}
JSON
git add -A
GIT_AUTHOR_DATE=2026-01-06T09:00:00Z GIT_COMMITTER_DATE=2026-01-06T09:00:00Z \
  git -c user.name=eval -c user.email=eval@example.invalid commit -qm "Footer landmark, review config"
