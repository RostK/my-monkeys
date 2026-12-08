import type { AgentDto } from "../../contracts/agent";
import * as repository from "./repository";

export async function listAgents(orgId: string): Promise<AgentDto[]> {
  const rows = await repository.listAgents(orgId);
  return rows.map(toDto);
}

function toDto(row: repository.AgentRow): AgentDto {
  return { id: row.id, name: row.name, status: row.status };
}
