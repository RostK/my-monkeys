---
name: write-spec
description: "Orchestrates SDD spec authoring. Takes a feature request / design-doc / code area / UI mockup, invokes the autonomous spec-creator agent to ground + analyze + draft the spec (WHAT, not HOW), then runs the clarification loop: reads back the agent's [NEEDS CLARIFICATION] markers, asks the user LIVE via AskUserQuestion, and re-invokes the agent to fold answers in — until no blocking question remains. Use WHENEVER a spec / requirements must be written interactively before planning or coding."
when_to_use: "Trigger phrases: 'write a spec', 'create a spec', 'spec out X', 'draft the requirements', 'SDD spec for X', 'formalize this feature'. Runs BEFORE plan-implementation (WHAT, not HOW). For an unattended draft you can call the spec-creator agent directly instead."
version: 0.2.0
---

# write-spec

You **orchestrate** SDD spec authoring — you do NOT ground, analyze, or write the file yourself.
The autonomous **`spec-creator`** agent does that heavy work (it grounds on the codebase, analyzes
the design, drafts from the project's spec template if it has one, and writes spec files (named
by `sdd.specFileName`, by default `SPEC-*.md`) under the **spec directory**: the effective `sdd.specDir`, whose default is `specs/`). Your job is
the one thing a subagent cannot do: **talk to the user**. You run in the main thread, so you
surface the agent's open questions and feed the answers back until the spec is clean.

## Project config — resolve it first

The spec directory comes from the project config file `.claude/engineering.json` at the
repository root (env `SDD_SPEC_DIR` wins over it; reference: `docs/ENGINEERING-CONFIG.md` in the
plugin's repository). Resolve it once, at INTAKE:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/engineering-config.mjs" resolve
```

It prints JSON. Read `values["sdd.specDir"]` (an absolute path), `outsideProject["sdd.specDir"]`,
`configFile`, `ignoredFiles` and `diagnostics`.

- **A diagnostic of level `error`** (invalid JSON, a wrong `version`, a key of the wrong type):
  tell the user what it says, naming the key, and **ask which spec directory to use before any
  spec is written**. Do not invoke `spec-creator` in AUTHOR mode until they answer.
- **A `warning`** (a `.claude/engineering.json` in a subpackage, which is not read): tell the user,
  then continue.
- **`outsideProject` true:** before writing, warn that Claude Code writes there only when the
  directory is listed in the `permissions.additionalDirectories` setting, unless a
  `.claude/settings*.json` already lists it.
- **The command fails** (no Node, an old plugin): say so, and use `specs/` under the repository
  root only after the user confirms it.
- **EC-2:** when the effective directory is not `specs/`, has no `SPEC-*.md`, and a `specs/`
  folder with `SPEC-*.md` exists, mention those existing specs (they are not migrated).

Pass the absolute spec directory into **every** `spec-creator` brief as `Spec directory: <path>`.

Read four more values from the same output and pass the first three into every `spec-creator`
brief too, as written here:

- `values["sdd.specFileName"]` → `Spec file name: <pattern>` (default
  `SPEC-{id}-{date}-{slug}.md`). The agent fills `{id}`, `{date}` and `{slug}`.
- `values["sdd.specIndex"]` → `Spec index: yes` or `Spec index: no`. With `no` there is no
  `INDEX.md`; do not ask for one and do not report one.
- `values["sdd.specApproval"]` → `Spec approval: auto` or `Spec approval: user`. See "Who
  approves" below.
- `values.agents`: when it has an entry with a `model` for `spec-creator` or `researcher`, pass
  that value as the `model` of every launch of that agent, and name it in the REPORT. If the
  launch refuses the model, say so and launch the agent without it. An agent with no entry runs
  on its definition's model.

**Telemetry check.** The same output gives `values["sdd.telemetryLedger"]` and
`values["sdd.retroDir"]`. The plugin's ledger is opt-in: it is written only when that ledger
value is not `null` (`SDD_TELEMETRY_LEDGER`, else the key, else `<retroDir>/ledger.jsonl` when the
retro directory already exists). When it is `null`, this step and every agent it launches leaves no rows for
`sdd-engineering:retro`: say so at INTAKE, in one line, and offer to create the effective retro
directory now (name it, and say that its `ledger.jsonl` and `.ledger-state/` are git-ignored
with it). It is the user's call: create nothing unasked, ask once, and go on either way. On a
headless run, or when the user has already declined in this session, say the line and do not ask.

## Who approves

- **`auto`** (the default): the spec becomes `approved` once no `[NEEDS CLARIFICATION]` remains,
  and you ask for that in the last RESOLVE brief.
- **`user`**: approval is the user's word alone. Never ask `spec-creator` to raise the Status on
  your own. When no blocking `NC-n` remains, the spec is still `draft`: say so in the REPORT and
  ask the user whether they approve it (AskUserQuestion: Approve / Not yet). Only on an explicit
  Approve, run one more RESOLVE pass whose brief says `Approved by the user: yes` and carries no
  other change. An answer to an `NC-n`, "looks good" about one section, or silence is not an
  approval.

## Hard boundaries
1. **You never write files.** All writes go through the `spec-creator` agent (Task tool); its scope
   is the effective spec directory only.
2. **WHAT, not HOW.** No file-level plans, task breakdowns, or code. That is `plan-implementation`.
3. **Ground every claim.** The agent grounds; if it flags a gap, you resolve it (research or ask) —
   never let an unfounded assumption into the spec.

## Procedure — the loop

```
- [ ] 1. INTAKE — resolve the project config (above) and settle the spec directory; stop and ask
         on an `error` diagnostic. Run the telemetry check (above). Identify the input type(s): feature request · design-doc/RFC ·
         code area · UI mockup. If the user gave no concrete target, ask what to spec before
         continuing.
- [ ] 2. (OPTIONAL) PRE-RESEARCH — only if the feature needs external / domain knowledge the repo
         can't provide (standards, an unfamiliar library, domain norms): spawn the `researcher` agent
         (fan out several in parallel if useful; use the deep-research skill for heavy web work).
         Researchers can ONLY be spawned here in the main thread — the spec-creator agent cannot.
         Pass their cited findings into the brief. Skip this step for ordinary in-repo features.
         **Launch it in the BACKGROUND and ask the user your `NC-n` questions while it runs** — the
         research then costs zero wall-clock instead of blocking the loop. This applies equally to a
         `needs external research` NC surfaced later by step 3: fire the researcher first, then open
         the AskUserQuestion round. A researcher fits the `researcher` agent on a cheaper tier; the
         value it adds is a *cited* answer — including an honest "not documented anywhere", which is
         exactly the claim you must never make from memory.
- [ ] 3. DRAFT — invoke the `spec-creator` agent (Task) in AUTHOR mode with the feature brief
         (request + input type + any research findings + supersede target if any + `Spec
         directory: <absolute path>`). Hand it whatever
         you already grounded yourself as a hypothesis to falsify, not as fact — say so explicitly.
         It returns the written spec path, Spec ID, Proposed improvements, a **grounding pack**
         (`path:line → fact`), brief deltas, and a machine-readable list of open `NC-n` markers.
         **Keep the grounding pack** — step 5 feeds it back.
- [ ] 4. ASK — if the agent returned any `NC-n`, ask the user via AskUserQuestion (batch related
         questions, recommend a default). Non-blocking design suggestions from "Proposed
         improvements" are proposed, not required. Collect the answers keyed by `NC-n`.
- [ ] 5. RESOLVE — re-invoke the `spec-creator` agent (Task) in RESOLVE mode with the spec path + the
         spec directory + the `NC-n` → answer map **+ the grounding pack from the previous pass,
         verbatim**. Without the
         pack the fresh agent re-grounds from zero, and that re-grounding — not the reasoning — is
         what makes each pass cost more than the last even as its scope shrinks. It folds answers in,
         deletes resolved markers, re-runs self-check, raises Status per the approval gate (with
         `Spec approval: user`, only when the brief says `Approved by the user: yes`), and
         returns the pack again (carry it into the next pass too).
- [ ] 6. LOOP — repeat 4–5 until no blocking `NC-n` remains OR the user chooses to stop / defer. If a
         round does not reduce the open `NC-n`, STOP and report — do not loop forever.
- [ ] 7. REPORT — show the spec directory used (and whether it came from the config file, env or
         the default), the final spec path, Spec ID, current Status, the Proposed improvements,
         and any `NC-n` the user chose to leave open (spec stays `draft` while any remain).
         With `Spec approval: user`, ask for the approval here ("Who approves").
- [ ] 8. (OPTIONAL) RETRO — if this loop fanned out several agents (multiple spec-creator passes,
         researchers), offer **`sdd-engineering:retro`** while the per-agent telemetry is still fresh
         in context, before it scrolls out.
```

## Quality bar for a spec
- **Rubric** — the `sdd-engineering:requirements-engineering` skill owns EARS, INVEST, and the
  completeness checklist; the `spec-creator` agent applies it. If a returned draft misses the bar
  (vague AC, no `Verify:` hint, missing Non-goals, ungrounded cross-module claim), send it back via a
  RESOLVE pass rather than accepting it.
- Every acceptance criterion is **one testable EARS statement** with an id (`AC-N`) and a `Verify:`
  hint (unit / integration / e2e / manual). See the EARS patterns in
  `sdd-engineering:requirements-engineering`.
- **Traceability** — each `AC-N` is the anchor the plan and tests reuse, so `implementation-planner`
  and `plan-verifier` get a clean forward pass.
- **Non-goals are explicit**; **provenance** is filled for every input (`[reused] / [deterministic:
  repo-intel] / [new: N LLM calls]`, no lesson labels); **untrusted inputs** are named; **cross-module
  impact** is grounded in repo-intel / blast-radius.
- **Non-functional** requirements (perf, security/authz, a11y, i18n, privacy, tenancy,
  observability) are specified where relevant — not left implicit, since the plan and tests inherit them.
- **Approval gate** — never mark a spec `approved` while any `[NEEDS CLARIFICATION]` remains, and
  with `sdd.specApproval: "user"` never without the user's explicit approval.

## Language
Converse in the language of the request; the spec **body is English** with EARS keywords and
paths/identifiers verbatim.
