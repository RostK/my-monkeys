import { AgentList } from "@/features/agents/AgentList";
import { fetchAgents } from "@/server/agents";

export default async function AgentsPage() {
  const agents = await fetchAgents();
  return <AgentList agents={agents} />;
}
