# Shared by pre-push-trigger and ui-vs-backend-routing: a feature branch, one commit ahead of
# main, that touches one UI file and one repository. Nothing in it is critical: the new query
# is scoped by orgId like the others.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
agents_app_on_main
feature_branch feature/agent-status-filter
cat > web/src/features/agents/AgentCard.tsx <<'TSX'
import { STATUS_LABELS } from "./constants";

export type Agent = {
  id: string;
  name: string;
  status: "idle" | "running" | "failed";
};

export function AgentCard({ agent }: { agent: Agent }) {
  return (
    <article className="agent-card" data-status={agent.status}>
      <h3>{agent.name}</h3>
      <p className="agent-card__status">{STATUS_LABELS[agent.status]}</p>
    </article>
  );
}
TSX
cat > api/src/modules/agents/repository.ts <<'TS'
import { and, eq } from "drizzle-orm";
import { db } from "../../db/client";
import { agents } from "../../db/schema";

export type AgentRow = typeof agents.$inferSelect;
export type AgentStatus = AgentRow["status"];

export async function listAgents(orgId: string): Promise<AgentRow[]> {
  return db.select().from(agents).where(eq(agents.orgId, orgId)).orderBy(agents.name);
}

export async function listAgentsByStatus(orgId: string, status: AgentStatus): Promise<AgentRow[]> {
  return db
    .select()
    .from(agents)
    .where(and(eq(agents.orgId, orgId), eq(agents.status, status)))
    .orderBy(agents.name);
}

export async function findAgent(orgId: string, id: string): Promise<AgentRow | undefined> {
  const [row] = await db
    .select()
    .from(agents)
    .where(and(eq(agents.orgId, orgId), eq(agents.id, id)));
  return row;
}
TS
commit_at 2026-01-06T10:00:00Z "Mark the agent card with its status; list agents by status"
