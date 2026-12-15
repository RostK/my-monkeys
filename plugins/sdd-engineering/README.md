# SDD Engineering

A complete **Spec-Driven Development (SDD)** workflow for Claude Code: turn a request into a reviewed
**spec**, then a file-level **plan**, then execute it with delegated implementation, layered review,
and runtime verification, and finally a **retro** that documents how well the workflow itself ran.

Agents are thin orchestrators; the reusable procedures live in skills. The review gate, the security
method and the role vocabulary come from [`engineering-core`](../engineering-core); the stack skills
(framework, data access, testing) come from the **convention packs** you install, and agents load
them by **role**. Structural review comes from
[`architecture-review`](../architecture-review), and investigation from
[`research-tools`](../research-tools) — all pulled in automatically as dependencies.

## The SDD loop

```
spec-creator ──▶ implementation-planner ──▶ run-plan ──▶ retro
   (WHAT)              (HOW)                (execute)   (document)
                                              │
              ┌───────────────────────────────┴───────────────────────────────┐
              build            review (parallel)            verify        gate
           implementer   plan-verifier · architecture-      /run     pr-self-review
                         reviewer · /code-review ·
                         test-quality
```

1. **`spec-creator`** — authors the spec (the **WHAT**: problem, EARS acceptance criteria,
   boundaries) via `sdd-engineering:write-spec` and `sdd-engineering:requirements-engineering`.
   It can't ask you mid-run, so open decisions become `[NEEDS CLARIFICATION: NC-n]` markers you resolve.
2. **`implementation-planner`** — read-only architect that turns the approved spec into a file-level
   plan (the **HOW**) via `sdd-engineering:plan-implementation`. Never writes code.
3. **`run-plan`** — orchestrates execution and delegates every edit:
   - **build** — fans out **`implementer`** per task unit (worktree-isolated, file-scoped, tests +
     typecheck green);
   - **review** (parallel) — **`plan-verifier`** (requirement coverage with `path:line` verdicts),
     **`architecture-reviewer`** (structure), `/code-review` (line-level bugs), and a test-quality
     pass (assertions that cannot fail, untested new branches, real-time sleeps);
   - **fix loop** → **runtime verify** (`/run` drives the real stack) → **gate**
     (`engineering-core:pr-self-review`) → report.
4. **`retro`** — documents SDD-harness performance: aggregates a durable telemetry ledger (see below)
   into a RETRO report + trend row and routes learnings back to project memory.

## Components

### Agents
| Agent | Role |
|-------|------|
| `spec-creator` | Authors/resolves the spec — WHAT only, with `NC-n` markers |
| `implementation-planner` | Read-only; turns a spec into a file-level plan |
| `implementer` | Executes ONE task unit in a git worktree, file-scoped, tests green |
| `plan-verifier` | Read-only acceptance gate: requirement traceability with `path:line` verdicts |

### Skills
| Skill | Purpose |
|-------|---------|
| `write-spec` | Drives spec authoring end-to-end |
| `requirements-engineering` | Completeness rubric for requirements |
| `plan-implementation` | Produces the file-level implementation plan |
| `run-plan` | Orchestrates the execution phase (build → review → fix → verify → gate) |
| `retro` | Documents harness performance from the telemetry ledger |

## Durable harness telemetry

SDD steps are often run **separately** — spec now, planning later, implementation in another session —
so by the end, the earlier steps' in-context telemetry is gone. To keep the record, this plugin ships a
**`SubagentStop` / `Stop` hook** that appends each step's telemetry (agent, tokens, tool-uses,
duration, status) to a durable per-project ledger (by default `retros/ledger.jsonl`). `retro` then
**aggregates the ledger** — so `write-spec` and planning performance survive to the final report.
*Capture is per-step; the documented report is end-of-run.*

**Capture is opt-in** (1.2.0+): the hook writes only when the project already has its retro
directory (`sdd.retroDir`, default `retros/`), or to wherever `sdd.telemetryLedger` /
`SDD_TELEMETRY_LEDGER` points. Installed at user scope, the plugin therefore leaves projects that
never asked for telemetry untouched. To turn it on with the defaults: `mkdir retros` (and git-ignore
`retros/ledger.jsonl` and `retros/.ledger-state/` — they are machine-local). The folder is looked
for in the session's project folder, so a session started inside a git worktree is captured only if
that checkout has it too (it does when retro reports are committed there), or when the ledger
setting names one shared ledger.

## Project configuration

A project can commit `.claude/engineering.json` at its repository root to move the spec, plan and
retro directories (for example under `docs/sdd/`), give `run-plan` worktree setup commands (installs,
codegen) or run its units one at a time in the main tree (`sdd.worktrees.mode: "sequential"`), and
set the telemetry ledger. It can also fit the spec step to its own habits (`sdd.specFileName`,
`sdd.specIndex`, `sdd.specApproval: "user"` so that only your word approves a spec, and
`sdd.designReview: "required"` so that `run-plan` waits for a design review of the plan) and choose
the model an agent runs on (`agents.plan-verifier.model`). Every key, its default and its environment override are in
[`docs/ENGINEERING-CONFIG.md`](../../docs/ENGINEERING-CONFIG.md). Without the file nothing changes.

## Usage

Typical flow (Claude also triggers these automatically when the context fits):

```
/sdd-engineering:write-spec      # spec-creator drafts the spec; resolve any NC-n markers
/sdd-engineering:plan-implementation   # implementation-planner produces PLAN-*.md in the plan directory (default plans/)
/sdd-engineering:run-plan        # execute the approved plan end-to-end
/sdd-engineering:retro           # document how the run went
```

## Dependencies

Installing `sdd-engineering` **auto-installs** its dependencies (`engineering-core` `^1.0.0`, `architecture-review` `^2.0.0`, `research-tools` `^1.0.0`; same marketplace):

```
sdd-engineering
├── research-tools              (researcher — investigation)
├── architecture-review ─┐      (architecture-reviewer — review phase)
└── engineering-core ◀───┘      (review gate, security method, roles; shared base)
```

**Stack skills come from convention packs**, which are not dependencies: install the ones for your
stack (`typescript-pack`, `zod-pack`, `react-next-pack`, `node-backend-pack`, or your own) and,
optionally, list them in `packs` in `.claude/engineering.json`. `run-plan` and `plan-implementation`
resolve the roles once per run and pass the role → skill map to every agent. With no pack installed
the workflow still runs; agents report "no skill for role `<role>`" where a stack skill would be.

## Install

```bash
claude plugin marketplace add RostK/my-monkeys
claude plugin install sdd-engineering@my-monkeys
```

## Versioning

See [CHANGELOG.md](CHANGELOG.md). Released as an immutable semver; dependencies are pinned with a caret range (`engineering-core` `^1.0.0`, `architecture-review` `^2.0.0`, `research-tools` `^1.0.0`).
