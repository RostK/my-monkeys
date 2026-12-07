import { eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import * as t from "../../db/schema.js";

export type ItemRow = typeof t.items.$inferSelect;

export async function listItems(workspaceId: string): Promise<ItemRow[]> {
  return db.select().from(t.items).where(eq(t.items.workspaceId, workspaceId)).orderBy(t.items.createdAt);
}
