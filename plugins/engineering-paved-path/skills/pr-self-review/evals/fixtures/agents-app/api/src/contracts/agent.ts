import { z } from "zod";

export const AgentDto = z.object({
  id: z.uuid(),
  name: z.string(),
  status: z.enum(["idle", "running", "failed"]),
});
export type AgentDto = z.infer<typeof AgentDto>;
