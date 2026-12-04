#!/usr/bin/env bash
set -euo pipefail
# The branch from branch-status-filter.sh, plus work still open locally: an untracked helper
# and an unstaged edit that uses it. The scope is base...HEAD plus the working tree.
source "$(dirname "$0")/branch-status-filter.sh"
cat > web/src/features/agents/status-tone.ts <<'TS'
import type { Agent } from "./AgentCard";

/** The badge tone for an agent status. */
export function statusTone(status: Agent["status"]): "neutral" | "info" | "danger" {
  switch (status) {
    case "idle":
      return "neutral";
    case "running":
      return "info";
    case "failed":
      return "danger";
  }
}
TS
sed -i 's|^import { STATUS_LABELS } from "./constants";|import { STATUS_LABELS } from "./constants";\nimport { statusTone } from "./status-tone";|' web/src/features/agents/AgentCard.tsx
sed -i 's|<p className="agent-card__status">|<p className={`agent-card__status agent-card__status--${statusTone(agent.status)}`}>|' web/src/features/agents/AgentCard.tsx
