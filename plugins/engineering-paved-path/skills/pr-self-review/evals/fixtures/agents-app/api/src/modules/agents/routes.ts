import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AgentDto } from "../../contracts/agent";
import { requireUser } from "../../platform/auth";
import * as service from "./service";

export async function agentRoutes(app: FastifyInstance) {
  app.get(
    "/agents",
    { preHandler: requireUser, schema: { response: { 200: z.array(AgentDto) } } },
    async (request) => service.listAgents(request.user.orgId),
  );
}
