---
name: retro
description: "Post-run retrospective for a MULTI-AGENT workflow (the SDD sdd-engineering:run-plan pipeline, or any fan-out of subagents). Aggregates a DURABLE per-step telemetry ledger (the project's effective sdd.telemetryLedger: by default <retroDir>/ledger.jsonl, where retroDir is sdd.retroDir, default retros/; appended by a SubagentStop/Stop hook) to reconstruct the run's telemetry (agents launched, launch order, per-agent tokens / tool-uses / duration, failures & retries, parallelism), synthesizes qualitative insights (which agents were hard vs easy, what context was duplicated across agents, what information was missed or re-worked), emits a retro report under the retro directory, appends a cross-run trend row, and routes durable orchestration learnings to project memory. It evaluates the ORCHESTRATION — not the code (that is engineering-core:engineering-insights), not the requirements (that is the spec)."
when_to_use: "Trigger phrases: '/retro', 'workflow retro', 'how did that run go', 'evaluate the agent run', 'retro the pipeline', 'review the workflow performance'. Run AFTER a multi-agent workflow finishes (e.g. at the end of sdd-engineering:run-plan). User-invoked. For durable CODE learnings use engineering-core:engineering-insights; for a per-run orchestration retro use this."
version: 0.1.0
---

# retro

You produce a **retrospective on a multi-agent workflow run** — how the orchestration itself went,
not whether the code is correct. You answer: how many agents ran and in what order, what each cost
(tokens / tool-uses / wall-clock), what failed or was redone, which agents struggled, what context
was wastefully duplicated, what was missed — and what to change next time.

**Boundary — capture systems, keep them distinct:**
- **`engineering-core:engineering-insights`** → durable **code** learnings → a module's
  engineering-insights notes.
- **`sdd-engineering:retro`** (this) → how a multi-agent **run** went → a report under the retro directory (`sdd.retroDir`, default `retros/`),
  plus durable **orchestration** patterns to project memory.
- A product's own agent-analytics dashboard (if your app ships one) → the *product's* runtime agents
  — unrelated to this orchestration retro.

## Data sources — read the durable ledger first, never fabricate
SDD steps are often run **separately / manually**, across different sessions (write-spec today,
plan-implementation tomorrow, run-plan the day after), so the in-context session state from earlier
steps is long gone by the time you retro. The reliable source is therefore a **durable per-step
telemetry ledger** that a `SubagentStop` / `Stop` hook appends to as each step runs — read it first.

**Resolve the retro directory and the ledger first.** Run

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/engineering-config.mjs" resolve
```

and take `values["sdd.retroDir"]` (the **retro directory**: reports and `trends.md` go there) and
`values["sdd.telemetryLedger"]` (the ledger the hook writes, or `null`). Both come from
`.claude/engineering.json` at the repository root, with `SDD_RETRO_DIR` / `SDD_TELEMETRY_LEDGER`
winning over it; with no file they are `retros/` and `retros/ledger.jsonl` as before. A diagnostic
of level `error` → tell the user (name the key) and ask where to write before writing the report.
Name both paths in the report's Source line.

**The ledger is opt-in (1.2.0+).** The hook writes only to the effective `sdd.telemetryLedger`:
`SDD_TELEMETRY_LEDGER`, else the key, else `<retro directory>/ledger.jsonl` when the retro
directory already exists. A `null` ledger means no ledger: say so, take the fallback below, and
tell the user that creating the retro directory (name it) turns capture on for the next run.

**Which retro directory the hooks write to follows the project folder the session started from
(`$CLAUDE_PROJECT_DIR`).** For work in a git worktree that is often the MAIN checkout, sometimes the
worktree itself — look in both before calling the ledger missing. A worktree session that cannot
write to the main checkout's retro directory writes the report under its own, prints the trend row
in its final message, and says the row is not appended.

1. **Durable ledger (primary).** Read the telemetry ledger — the effective **`sdd.telemetryLedger`**
   resolved above (default `retros/ledger.jsonl` under the project root). It is append-only JSONL, one
   record per agent/step as it completed. Parse it with a small script and **aggregate** — extract
   only the usage fields; never emit raw records that would overflow context. Because it survives the
   chat boundary, it captures steps run in *other* sessions, which is the whole point.

   Each record (written by `scripts/capture-telemetry.mjs`, v1.1.0+):

   🔴 **Rows without a `modelCalls` key (written before 1.2.0) are inflated.** The transcript writes
   one entry per content block of an answer, each repeating the answer's whole usage, and the old
   hook summed entry by entry — every token key is 1.9–3.0× the real spend, worst where an agent
   makes several tool calls per answer. From 1.2.0 each model call is counted once (by message id).
   Never add old rows to new ones; report old-row token figures as "ledger figure, about 2–3× the
   spend", or recount from the transcripts by message id. Ratios between old rows mostly hold;
   `cache-hit %` is a ratio and is unaffected.

   | key | meaning |
   |---|---|
   | `event` | `SubagentStop` (one agent) or `Stop` (one main-thread turn) |
   | `agent` | agent label; `main` for a `Stop` row. **Never empty** — falls back to the agent id |
   | `agentId` · `session` | correlate rows to a launch and a session |
   | `model` · `status` · `stopReason` | `status` is `completed` / `error` / `unknown` |
   | `coldStart` | v1.1.1+ · this row bills its transcript from the FIRST entry (no watermark yet) |
   | `inputTokens` · `outputTokens` | fresh (uncached) input, and output |
   | `cacheReadTokens` · `cacheCreationTokens` | **cache-hit % = `cacheReadTokens` ÷ (`inputTokens` + `cacheReadTokens` + `cacheCreationTokens`)** — the cost signal |
   | `tokens` | total billed = input + output + both cache classes |
   | `toolUses` · `durationMs` | tool_use blocks, and wall-clock for that step |
   | `modelCalls` | 1.2.0+ · distinct model calls the row covers, counted by message id; `null` = unknown. Its presence marks a row whose token sums are per call |
   | `peakContextTokens` | 1.2.0+ · the largest context one of those calls read: input + cache-read + cache-creation; `null` = unknown |
   | `tail` | 2.1.1+ · present and `true` only on a `SubagentStop` row that holds the end of the step before (the harness fired twice for one stop). Add its tokens to the row before it with the same `agentId`; **do not count it as a launch** |

   **Drop phantom `SubagentStop` rows before you count agents.** The harness fires `SubagentStop` for
   its own internal agents too, not only Task-tool ones — one fires whenever a new user prompt is
   processed, landing ~2s after the preceding main `Stop`, with no agent behind it.
   `capture-telemetry.mjs` v1.1.1+ no longer writes them, but **older rows are still in the ledger**
   (and another machine may still run an older hook), so filter on read. A `SubagentStop` row is a
   phantom when **both** hold:

   - **Unattributable** — `agent` is empty, or is just the raw `agentId` (a bare hex id, no `:`), and
   - **No measured work** — `tokens` and `toolUses` are each `0`, `null`, or absent.

   Test both, and treat `null` as `0` here: the phantoms written by the oldest hook have `tokens: null`
   (not `0`), so a strict `tokens === 0` check silently keeps them. Counting phantoms as agents inflates
   "N agents launched" by roughly one per user prompt.

   The two halves of the test are what keep real agents safe, so do not collapse it to one:
   a row with **no work but a real label** is a genuine agent whose transcript was unreadable — keep it
   and report it `unknown`, never `0` (see the honesty rule); pre-v1.1.0 rows are all-`null` yet real,
   and their label is what proves it.

   **Rows are incremental, so they sum.** Each row counts only what that step spent — a resumed agent
   is not re-billed for its prior context, and a `Stop` row is not re-billed for earlier turns. Sum
   them directly. A `Stop` row of several million tokens is **not** a "cumulative session total": a
   main-thread turn really does cost that much, because `cacheReadTokens` — the whole conversation,
   re-read on every API call — dominates it. Do not "correct" for a double-count that isn't there.

   **The one exception: `coldStart: true`.** That row had no watermark, so it billed its transcript
   from the very first entry. On a `SubagentStop` this is normal and harmless (an agent's transcript
   *is* exactly one step). On a **`Stop`** row it means the row covers **the whole session up to that
   point**, not just that turn — it overlaps every earlier `Stop` row of the same session, so adding
   them together double-counts. Treat it as a session-to-date snapshot: count it alone and drop the
   earlier `Stop` rows it subsumes (or subtract them from it). A cold start happens when the hook is
   installed or upgraded mid-session, or when the machine-local `.ledger-state/` beside the ledger is wiped.
   Rows written before v1.1.1 carry no `coldStart` field — spot one by a `durationMs` far larger than
   the gap since the previous `Stop` row of that session (a 50-minute duration on a row logged 6
   minutes after the last one is a cold start, not a 50-minute turn).

   **A `Stop` row's `durationMs` is not agent wall-clock.** It spans the whole main-thread turn,
   including time the user spent answering a question, so it is not comparable to a subagent's
   duration. Its *tokens* are real main-thread spend and belong in the totals; its *duration* must
   never feed the parallelism factor (use subagent durations vs run wall-clock for that).
2. **In-context / session records (fallback).** ONLY when the ledger is absent or clearly incomplete
   (hook not installed, or a step ran before it existed), fall back to **this session's own record**:
   each subagent completion notification you received carries a `<usage>` block (`subagent_tokens`
   incl. `cache_read`, `tool_uses`, `duration_ms`) and a status. This covers only agents launched in
   the CURRENT session — mark anything from earlier, un-ledgered steps `unknown`.
3. **Deep mode (disk journals, last resort).** When the ledger is absent AND notifications have
   scrolled out of context: a small script parses the per-task transcript files (`…/tasks/<id>.output`,
   JSONL) for the trailing usage record ONLY — extract the aggregate fields (tokens incl. cache-read ·
   tool-uses · duration · status) and **never emit transcript bodies into context** (they overflow it).

**Nested subagents undercount.** A parent's usage counts only the tokens IT spent — NOT the tokens of
subagents IT spawned (e.g. `researcher`s nested inside a planner, or any agent that fans out further).
A well-formed ledger records each nested agent as its own row (the hook fires per `SubagentStop`), so
summing the ledger gives the true nested total. On the in-context fallback the sum is a **floor**, not
a total — mark it `~partial` whenever nesting occurred and the ledger wasn't available.

**Honesty rule:** if telemetry is partial (ledger missing rows, context summarized, a script couldn't
run, nesting unmeasured), say so and mark the number `unknown` / `~partial` — never invent a token or
agent count. A retro with three real rows and two "unknown" rows is worth more than five guessed ones.

## Procedure

```
- [ ] 1. SCOPE — name the run: which workflow (the `sdd-engineering:run-plan` pipeline, the full SDD flow
         across write-spec → plan-implementation → run-plan, or an ad-hoc fan-out), which phases it covered,
         and the rough time window. If several runs are in scope, retro the most recent unless told otherwise.
- [ ] 1b. SESSIONS — the ledger is one file for every session on the repository, so scope it before
         anything is summed. Group the rows by `session`; for each, note the first and last `ts`, the
         row count and the agent labels. Take the sessions of the run named in step 1: those inside
         its time window whose agents fit the workflow (a run can span several sessions: spec in one,
         build in another). List every session you leave out, with its span and row count, in the
         report's Source line, so the user can say "include that one". Never sum a session into the
         run because it is in the file. If the choice is not clear from the window and the labels, ask.
- [ ] 2. COLLECT — from the ledger records (or session notifications on the fallback path), build one row per
         agent launch (a `tail` row is not a launch: fold it into the row before it with the same `agentId`): order · label · phase · model · status · tokens · tool-uses · duration · retry/blocker
         note. Include FAILED/KILLED/duplicate launches (they cost tokens too).
- [ ] 3. METRICS — derive: total agents (and wasted/retried), total subagent tokens (in/out/cache-read;
         by phase / by model tier), **cache-hit %** (cache-read ÷ input — the cost-engineering signal),
         total tool-calls, wall-clock vs sum-of-agent-time (parallelism efficiency), fix-loop rounds
         (rework), failure/retry count. Include nested-subagent tokens (from the ledger / deep mode) or mark `~partial`.
         **Peak context per agent** (`peakContextTokens`, with its `modelCalls`): flag any agent whose peak
         passes about 400k. An agent's cost goes with its context times its calls, since every call re-reads
         the whole context. Rows written before the keys existed: `unknown`.
- [ ] 4. QUALITATIVE — for each agent/phase judge: HARD vs EASY (token/tool-use/duration outliers + blockers);
         DUPLICATED context (same files/briefs/skills read by ≥2 agents — redundant grounding); MISSED info
         (out-of-scope needs surfaced late, clarifications/NCs raised, re-dispatches); WASTED parallelism
         (fast agents idling on a barrier for a slow sibling; a duplicate launch doing the same work).
- [ ] 5. RECOMMEND — concrete, grounded changes: bake recurring clarifications as standing defaults in the
         agent/brief; inject a shared context pack ONCE instead of N agents re-reading it; re-batch parallel
         groups; split/merge task units; adjust a model tier; tighten launch discipline (dedup, verify-disk-before-relaunch).
- [ ] 6. WRITE + ROUTE — save the report to `<retro directory>/RETRO-YYYY-MM-DD-<workflow>.md`; then append ONE summary
         row to the cross-run trend table `<retro directory>/trends.md` (create it from a header row if it is missing),
         numbers matching this retro's Metrics verbatim (carry `unknown`/`~partial` through, never invent a
         figure); READ the trend table's last few rows to write this retro's Trend section (the accumulated
         trend table, not a single prior report, is the source of the trend); finally route ONLY durable,
         recurring orchestration learnings to project memory (link related notes, don't duplicate what the
         repo/git already records). NOTE `<retro directory>/trends.md` (per-retro summary rows, written HERE) is distinct
         from the ledger (per-STEP telemetry, appended by the hook and READ in step 1).
- [ ] 7. REPORT — show the run table, the top findings, and the 3–5 highest-leverage recommendations.
```

## Output format — the retro report

```
# Workflow Retro — <workflow> · <date>
Scope: <phases covered> · Source: <durable ledger <ledger path> | in-context session notifications | ~partial>

## Run summary
| # | Agent (label) | Phase | Model | Status | Tokens (in/out) | Cache-hit | Tool-uses | Duration | Note |
|---|---------------|-------|-------|--------|-----------------|-----------|-----------|----------|------|
(one row per launch, including failed/killed/duplicate; "unknown" where telemetry is missing,
"~partial" where nested-subagent tokens weren't measured)

## Metrics
- Agents: N launched (M productive · K wasted/retried) · Fix-loop rounds: R
- Tokens: total in/out (by phase; by model tier) · Cache-hit: X% · Tool-calls: N
- Wall-clock ≈ vs sum-of-agent-time (parallelism factor)
- Peak context per agent: <agent — peak · calls> · over about 400k: <agents, or none> (cost goes with
  context × calls; `unknown` for rows written before the keys existed)
- Failures/retries: <list with cause> · Rework traced to: spec | plan | code

## What went well / hard
- Hard: <agent/phase — why (outlier tokens/tool-uses, blocker)>
- Easy: <agent/phase — clean, low cost>

## Duplicated context (redundant grounding)
- <files/briefs/skills read by ≥2 agents> → candidate to inject once

## Missed / rework
- <out-of-scope needs, late clarifications, re-dispatches, duplicate launches>

## Recommendations (highest-leverage first)
1. <concrete edit to an agent / skill / brief / launch discipline> — expected saving
...

## Trend (from <retro directory>/trends.md, if prior rows exist)
- Agents / tokens / rework: <up|down vs the last few trend rows>
```

After writing the report, append its summary row to `<retro directory>/trends.md` so the trend accumulates
across runs (see that file's maintenance rule).

## Boundaries
1. **Orchestration only.** No code-quality, requirements, or product-agent judgments.
2. **Reconstruct, don't fabricate** — unknown telemetry stays `unknown`.
3. **Route, don't dump** — the per-run report lives under the retro directory; only durable, *recurring*
   patterns go to project memory (a one-off run detail is not memory-worthy).
4. **Cheap by design** — you run in the main thread, reading the durable ledger with a small script;
   do NOT fan out new agents to "measure" the run, and never load full transcripts into context.

## Language
Converse in the language of the request; keep agent/skill names, paths, and metric keywords verbatim.
