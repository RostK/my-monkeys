import type { FastifyReply, FastifyRequest } from "fastify";

/** preHandler: 401 unless the session resolved a user (with its orgId) for this request. */
export async function requireUser(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) {
    return reply.code(401).send({ error: "unauthorized" });
  }
}
