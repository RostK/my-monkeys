#!/usr/bin/env bash
set -euo pipefail
# Client constants renamed (with every use updated) and a React Testing Library test added.
# Nothing is critical.
source "$(dirname "$0")/lib.sh"
agents_app_on_main
feature_branch chore/agent-constants
cat > web/src/features/agents/constants.ts <<'TS'
export const AGENT_STATUS_LABELS = {
  idle: "Idle",
  running: "Running",
  failed: "Failed",
} as const;

export const AGENTS_PAGE_SIZE = 20;
TS
sed -i 's/STATUS_LABELS/AGENT_STATUS_LABELS/g' web/src/features/agents/AgentCard.tsx
sed -i 's/\bPAGE_SIZE\b/AGENTS_PAGE_SIZE/g' web/src/features/agents/AgentList.tsx
cat > web/src/features/agents/AgentCard.test.tsx <<'TSX'
import { render, screen } from "@testing-library/react";
import { AgentCard } from "./AgentCard";

test("shows the agent's name and its status label", () => {
  render(<AgentCard agent={{ id: "a1", name: "Indexer", status: "running" }} />);

  expect(screen.getByRole("heading", { name: "Indexer" })).toBeInTheDocument();
  expect(screen.getByText("Running")).toBeInTheDocument();
});
TSX
commit_at 2026-01-06T10:00:00Z "Rename the agent constants; test AgentCard"
