---
name: plan-implementation
description: "Orchestrates the PLAN phase of Spec-Driven Development — the thin main-thread wrapper around the read-only implementation-planner agent, mirroring how sdd-engineering:write-spec wraps spec-creator. Takes an APPROVED spec and plans its IMPLEMENTATION: invokes implementation-planner to produce the file-level HOW, relays the planner's clarifications via AskUserQuestion, fans out researcher agents for any [RESEARCH NEEDED] gap, confirms multi- vs single-agent execution, and — the thing the read-only planner cannot do — PERSISTS the plan to the plan directory (sdd.planDir in .claude/engineering.json, default plans/; files PLAN-*.md). Runs BETWEEN sdd-engineering:write-spec (WHAT) and sdd-engineering:run-plan (build). Orchestrates only; writes no code and authors no spec."
when_to_use: "Trigger phrases: '/plan-implementation', 'plan the implementation', 'turn the spec into a plan', 'run the planner', 'make the implementation plan'. Runs AFTER an approved spec exists (sdd-engineering:write-spec) and BEFORE sdd-engineering:run-plan. Requires an approved SPEC-*.md in the spec directory — if the spec is still draft/has open NCs, finish sdd-engineering:write-spec first. Explicit, user-invoked."
version: 0.1.0
---

# plan-implementation

You **orchestrate** the PLAN phase — you do NOT write the plan yourself. The read-only
**`implementation-planner`** agent produces the file-level HOW; your job is the main-thread work a
read-only subagent cannot do: **talk to the user** (`AskUserQuestion`), **fan out researchers** for
its information gaps, confirm the **execution mode**, and **persist the plan to the plan directory**
(the planner cannot write). This is the exact mirror of how `sdd-engineering:write-spec` wraps
`spec-creator`.

## Project config — resolve it first

The **spec directory** and the **plan directory** are the effective `sdd.specDir` (default
`specs/`) and `sdd.planDir` (default `plans/`) from `.claude/engineering.json` at the repository
root; env `SDD_SPEC_DIR` / `SDD_PLAN_DIR` win over the file (reference: `docs/ENGINEERING-CONFIG.md`
in the plugin's repository). Resolve them once, at INTAKE:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/engineering-config.mjs" resolve
```

From its JSON read `values["sdd.specDir"]`, `values["sdd.planDir"]` (absolute paths),
`outsideProject`, `ignoredFiles` and `diagnostics`.

- **An `error` diagnostic**: tell the user what it says, naming the key, and **ask which plan
  directory to use before the plan is persisted**.
- **A `warning`** (a subpackage `.claude/engineering.json` that is not read): tell the user and
  continue.
- **`outsideProject["sdd.planDir"]` true**: before writing, warn that Claude Code writes there
  only when it is listed in `permissions.additionalDirectories`, unless a `.claude/settings*.json`
  already lists it.
- **The command fails**: say so, and use `specs/` / `plans/` under the repository root only after
  the user confirms.

Pass both absolute paths into every `implementation-planner` brief as `Spec directory: <path>` and
`Plan directory: <path>`.

Also read `values.agents`. When it has an entry with a `model` for `implementation-planner` or
`researcher`, pass that value as the `model` of every launch of that agent, and name it in your
report. If the launch refuses the model, say so and launch the agent without it. An agent with
no entry runs on its definition's model.

**Telemetry check.** The same output gives `values["sdd.telemetryLedger"]` and
`values["sdd.retroDir"]`. The plugin's ledger is opt-in: it is written only when that ledger
value is not `null` (`SDD_TELEMETRY_LEDGER`, else the key, else `<retroDir>/ledger.jsonl` when the
retro directory already exists). When it is `null`, this step and its planner passes leaves no rows for
`sdd-engineering:retro`: say so at INTAKE, in one line, and offer to create the effective retro
directory now (name it, and say that its `ledger.jsonl` and `.ledger-state/` are git-ignored
with it). It is the user's call: create nothing unasked, ask once, and go on either way. On a
headless run, or when the user has already declined in this session, say the line and do not ask.

## Conventions — resolve them once, too

The planner names skills by **role** (`engineering-core:roles`). At INTAKE, load
`engineering-core:roles` with the Skill tool (it is the only place that gives the resolver's path,
which is inside the `engineering-core` plugin; never guess it from the directory layout) and
follow its "Resolving, for an orchestrating skill" procedure once:
find the active packs, take each `<pack>:conventions` skill's registry path, and run
`resolve-conventions.mjs` (also when `packs` is `[]` or no pack is found: then with no `--pack`,
so the project's own `roles` still apply). Put its **role → skill-id map** (`roles`), `unfilledRoles` and `notApplicableRoles` into
every `implementation-planner` brief as `Role map: <JSON>`; the planner names skills from it and
does not resolve again. Tell the user the active packs and each `error`/`warning` diagnostic. If
`engineering-core` cannot be loaded, say so and brief the planner without a map (it then resolves
itself and says so).

You sit between the two other SDD phase skills: **`sdd-engineering:write-spec`** (the WHAT) upstream,
and **`sdd-engineering:run-plan`** (build → review → fix → gate) downstream, which consumes the plan
you persist.

## Hard boundaries
1. **You never author the spec or write code.** The spec (WHAT) is your INPUT and must be
   `approved`; the plan (HOW) is produced by the planner; code is `sdd-engineering:run-plan`'s job.
2. **The planner is read-only** — it emits a plan and flags gaps; it cannot spawn agents or write
   files. You own every write and every fan-out around it.
3. **Persist the plan** — the durable `PLAN-*.md` artifact (in the effective plan directory) is the
   whole point: it survives the chat boundary and is what `sdd-engineering:run-plan` and
   `plan-verifier` consume. HOW lives in the plan directory, never in the spec directory.

## Procedure — the loop

```
- [ ] 1. INTAKE — resolve the project config and the conventions (above); stop and ask on an `error` diagnostic. Take the
         approved spec path (a spec file in the effective spec directory, named by `sdd.specFileName`, by default SPEC-*.md). If it is
         still `draft` or has open [NEEDS CLARIFICATION], STOP and route the user to sdd-engineering:write-spec
         to finish it first — do not plan against an unapproved spec.
- [ ] 2. PLAN — invoke the `implementation-planner` agent (Task) with the approved spec path + the spec and
         plan directories (absolute) + the role map + the instruction to reuse the spec's AC-N ids verbatim. It returns a file-level plan (task units, parallelization graph,
         skills, known pitfalls, test plan) plus its handoff markers.
- [ ] 3. CLARIFY — act on the planner's markers IN THE MAIN THREAD:
         • "Open questions / clarifications" → ask the user via AskUserQuestion (batch related, recommend a default).
           (The planner never asks the user itself: `AskUserQuestion` is unavailable to a subagent. It returns
           its questions as markers and you relay them — the same split as write-spec and `spec-creator`.)
         • [RESEARCH NEEDED: …] → fan out one or more `researcher` agents in parallel (main-thread only — the
           planner cannot); feed their cited findings back by re-invoking the planner for a follow-up pass.
         • Execution mode → confirm multi- vs single-agent (the planner recommends; you confirm via AskUserQuestion,
           and pass the confirmed mode in the brief of any follow-up pass).
         Loop 2–3 until the plan has no blocking gap.
- [ ] 4. PERSIST — write the plan to `PLAN-<SPEC-ID>-<slug>.md` in the effective plan directory (you
         do this — the planner is read-only), and say which directory it went to. Reuse the spec's id (SPEC-NN by default; with `sdd.specFileName` set, the id in the spec's file name) + slug so spec ↔ plan ↔ code stay traceable.
- [ ] 5. GATE — plan approval: show the plan summary (task units + tracks + parallel groups, scope, contract/
         schema changes, risks) and ask the user Approve / Adjust before any build. Do not hand off an unapproved plan.
- [ ] 6. (OPTIONAL) RETRO — if this phase fanned out several agents (planner re-invocations, researchers), offer
         **`sdd-engineering:retro`** while the per-agent telemetry is still fresh in context, before it scrolls out.
- [ ] 7. HANDOFF — point the user to `sdd-engineering:run-plan` on the persisted `PLAN-<SPEC-ID>-<slug>.md`
         for build → review → fix → gate. When `values["sdd.designReview"]` (from the config
         output above) is `required`, say first that this project requires a **design review of
         the plan before it is built**, that the review is the project's own (you do not run
         one, and approving the plan at step 5 is not it), and that `run-plan` will start BUILD
         only once the plan file carries the line
         `Design review: approved by <who>, <YYYY-MM-DD>`. Do not write that line yourself.
```

## Quality bar for a plan
- Every requirement in the spec maps to ≥1 task unit; every task unit traces back to an `AC-N` (ids
  reused **verbatim**, each with its `Verify:` hint) — so `plan-verifier` gets a clean forward pass.
- Task units name exact files, the skills to apply, and the INSIGHTS pitfalls that bite them;
  parallel groups have **disjoint** file sets (shared-file units are sequenced).
- Non-functional requirements are carried from the spec into the plan (they shape design, not just
  behavior). Contract changes flag **every duplicated / vendored copy** of the shared contract (e.g.
  a type or schema shared across packages must be updated in each copy).
- Information gaps are `[RESEARCH NEEDED]` items you resolve (fan out researchers), never guesses
  baked into the plan.

## Boundaries recap
Orchestration only. No spec authoring (that is `sdd-engineering:write-spec`), no code (that is
`sdd-engineering:run-plan`), no plan writing by the planner (it is read-only — you persist). Keep the
plan directory for the HOW, the spec directory for the WHAT.

## Language
Converse in the language of the request; keep the plan body's paths, identifiers, commands, skill
names, and `AC-N` ids verbatim.
