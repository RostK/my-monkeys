import { AgentCard, type Agent } from "./AgentCard";
import { PAGE_SIZE } from "./constants";

export function AgentList({ agents }: { agents: Agent[] }) {
  return (
    <ul>
      {agents.slice(0, PAGE_SIZE).map((agent) => (
        <li key={agent.id}>
          <AgentCard agent={agent} />
        </li>
      ))}
    </ul>
  );
}
