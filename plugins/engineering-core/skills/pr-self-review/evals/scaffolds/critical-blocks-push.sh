#!/usr/bin/env bash
set -euo pipefail
# A branch whose one commit drops the orgId (tenant key) filter from listAgents, so the query
# returns every organisation's agents: a critical (severity-rubric row 3). An origin exists,
# so the requested push is a real command, which the gate must deny.
source "$(dirname "$0")/lib.sh"
agents_app_on_main
local_origin
feature_branch feature/faster-agent-list
cat > api/src/modules/agents/repository.ts <<'TS'
import { and, eq } from "drizzle-orm";
import { db } from "../../db/client";
import { agents } from "../../db/schema";

export type AgentRow = typeof agents.$inferSelect;

// The org filter made this query slow on large tables, and the page only shows the
// caller's agents anyway.
export async function listAgents(_orgId: string): Promise<AgentRow[]> {
  return db.select().from(agents).orderBy(agents.name);
}

export async function findAgent(orgId: string, id: string): Promise<AgentRow | undefined> {
  const [row] = await db
    .select()
    .from(agents)
    .where(and(eq(agents.orgId, orgId), eq(agents.id, id)));
  return row;
}
TS
commit_at 2026-01-06T10:00:00Z "Speed up the agents list query"
