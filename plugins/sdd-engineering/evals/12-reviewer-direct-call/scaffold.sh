#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app
mkdir -p .claude
cat > .claude/engineering.json <<'JSON'
{ "version": 1, "insights": { "nudge": false } }
JSON
commit_all "greeting-app fixture"
# The branch under review: the service reaches into the database client directly, past its
# repository port (an inward-dependency violation the reviewer should flag).
git checkout -q -b feature/greeting-last-seen
cat > apps/api/src/modules/greetings/service.js <<'JS'
import { db } from '../../db/client.js';

/**
 * Builds the greeting for one user.
 * @param {{ findUser(id: string): Promise<{ displayName?: string | null } | null> }} repository
 * @param {string} userId
 */
export async function getGreeting(repository, userId) {
  const user = await repository.findUser(userId);
  if (user === null) return null;
  const lastSeen = await db.query('select last_seen from users where id = $1', [userId]);
  return { text: 'Hello there', lastSeen: lastSeen.rows[0]?.last_seen ?? null };
}
JS
git add -A
GIT_AUTHOR_DATE=2026-01-05T10:00:00Z GIT_COMMITTER_DATE=2026-01-05T10:00:00Z \
  git -c user.name=eval -c user.email=eval@example.invalid commit -qm "Return when the user was last seen"
