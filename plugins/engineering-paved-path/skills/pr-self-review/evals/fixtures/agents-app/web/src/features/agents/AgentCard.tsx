import { STATUS_LABELS } from "./constants";

export type Agent = {
  id: string;
  name: string;
  status: "idle" | "running" | "failed";
};

export function AgentCard({ agent }: { agent: Agent }) {
  return (
    <article className="agent-card">
      <h3>{agent.name}</h3>
      <p>{STATUS_LABELS[agent.status]}</p>
    </article>
  );
}
