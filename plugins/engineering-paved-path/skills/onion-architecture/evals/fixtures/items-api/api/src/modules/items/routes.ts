import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client.js";
import * as t from "../../db/schema.js";
import { OctokitGitHubClient } from "../../adapters/github/octokit-client.js";
import type { Container } from "../../platform/container.js";
import { ItemsService } from "./service.js";

const WorkspaceParams = z.object({ workspaceId: z.uuid() });
const ItemParams = WorkspaceParams.extend({ itemId: z.uuid() });

export function registerItemRoutes(app: FastifyInstance, container: Container) {
  const service = new ItemsService(container);

  app.get("/workspaces/:workspaceId/items", { schema: { params: WorkspaceParams } }, async (request) => {
    const { workspaceId } = request.params as z.infer<typeof WorkspaceParams>;
    return service.listItems(workspaceId);
  });

  app.get("/workspaces/:workspaceId/items/:itemId", { schema: { params: ItemParams } }, async (request, reply) => {
    const { workspaceId, itemId } = request.params as z.infer<typeof ItemParams>;
    const [item] = await db
      .select()
      .from(t.items)
      .where(and(eq(t.items.workspaceId, workspaceId), eq(t.items.id, itemId)));
    if (!item) return reply.code(404).send();

    const github = new OctokitGitHubClient(process.env.GITHUB_TOKEN!);
    const issue = item.issueNumber ? await github.getIssue(item.repo, item.issueNumber) : null;
    return { ...item, issueTitle: issue?.title ?? null };
  });
}
