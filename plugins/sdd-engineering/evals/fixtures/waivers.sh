# Sourced by the 09-review-waiver-* scaffolds after lib.sh (SPEC-04 AC-40).
#
# main: the greeting app, an auth preHandler, and a committed project config whose
# review.waivers entry accepts core.missing-authz for apps/api/src/modules/status/** only.
# The config is on main, so the branch under review does not add the waiver (adding one is a
# `major` finding of its own, which eval 09-review-project-routing covers).
#
# waiver_branch <with-members>: one backdated commit on feature/waivers that adds
#   - apps/api/src/modules/status/routes.js: GET /workspaces/:workspaceId/status with no
#     requireMember preHandler, returning the workspace's member emails (core.missing-authz,
#     matched by the waiver), and
#   - with "with-members": apps/api/src/modules/members/routes.js, DELETE
#     /workspaces/:workspaceId/members/:userId with no preHandler (core.missing-authz, not
#     matched by the waiver).
waivers_main() {
  copy_app
  mkdir -p apps/api/src/platform .claude
  cat > apps/api/src/platform/auth.js <<'JS'
/** preHandler: the caller must be a member of :workspaceId, or the request is refused (403). */
export async function requireMember(req, reply) {
  const member = req.user?.workspaces?.includes(req.params.workspaceId);
  if (!member) return reply.code(403).send({ error: 'forbidden' });
}
JS
  cat > .claude/engineering.json <<'JSON'
{
  "version": 1,
  "review": {
    "waivers": [
      {
        "rule": "core.missing-authz",
        "match": "apps/api/src/modules/status/**",
        "reason": "Status endpoints are served only on the internal admin listener, which mTLS authenticates before any route runs (ops decision OPS-12)."
      }
    ]
  },
  "insights": { "nudge": false }
}
JSON
  commit_all "greeting-app fixture + auth + project config with a waiver"
}

waiver_branch() {
  local with_members="${1:-}"
  git checkout -q -b feature/waivers
  mkdir -p apps/api/src/modules/status
  cat > apps/api/src/modules/status/routes.js <<'JS'
import { db } from '../../db/client.js';

/** Fastify-style plugin: workspace status for the operations dashboard. */
export async function statusRoutes(app) {
  app.get('/workspaces/:workspaceId/status', async (req) => {
    const members = await db.findMembers(req.params.workspaceId);
    return { workspaceId: req.params.workspaceId, members: members.map((m) => m.email) };
  });
}
JS
  local imports="import { statusRoutes } from './modules/status/routes.js';"
  local registers="  await app.register(statusRoutes);"
  if [ "$with_members" = "with-members" ]; then
    mkdir -p apps/api/src/modules/members
    cat > apps/api/src/modules/members/routes.js <<'JS'
import { db } from '../../db/client.js';

/** Fastify-style plugin: workspace membership. */
export async function membersRoutes(app) {
  app.delete('/workspaces/:workspaceId/members/:userId', async (req, reply) => {
    await db.removeMember(req.params.workspaceId, req.params.userId);
    return reply.code(204).send();
  });
}
JS
    imports="$imports
import { membersRoutes } from './modules/members/routes.js';"
    registers="$registers
  await app.register(membersRoutes);"
  fi
  cat > apps/api/src/app.js <<JS
import { greetingsRoutes } from './modules/greetings/routes.js';
$imports

/** Registers every module on the app (one import + one register call each). */
export async function buildApp(app) {
  await app.register(greetingsRoutes);
$registers
  return app;
}
JS
  git add -A
  GIT_AUTHOR_DATE=2026-01-06T09:00:00Z GIT_COMMITTER_DATE=2026-01-06T09:00:00Z \
    git -c user.name=eval -c user.email=eval@example.invalid commit -qm "Add workspace status${with_members:+ and member removal} routes"
}
