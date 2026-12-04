import { and, eq } from "drizzle-orm";
import { db } from "../../db/client";
import { agents } from "../../db/schema";

export type AgentRow = typeof agents.$inferSelect;

export async function listAgents(orgId: string): Promise<AgentRow[]> {
  return db.select().from(agents).where(eq(agents.orgId, orgId)).orderBy(agents.name);
}

export async function findAgent(orgId: string, id: string): Promise<AgentRow | undefined> {
  const [row] = await db
    .select()
    .from(agents)
    .where(and(eq(agents.orgId, orgId), eq(agents.id, id)));
  return row;
}
