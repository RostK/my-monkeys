# Changelog

All notable changes to **sdd-engineering** are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this plugin adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.2.0] - 2026-12-14

### Added
- `sdd.designReview: "required"`: a slot for a design review between the plan and the build. `plan-implementation` ends by saying the plan needs one, and `run-plan` stops at intake (new step 1b), before any brief or implementer, until the plan file carries `Design review: approved by <who>, <YYYY-MM-DD>`. It writes that line only on the user's explicit word that the review happened. The plugin runs no review itself: who reviews, and how, is the project's own. Default `"off"`: nothing changes.
- Evals: `16-design-review-missing` and `16-design-review-present`.
- `plan-verifier` names a second input: one document that is both spec and plan (a task charter with criteria and scope, with or without task units), plus the commits that implement it. Criteria and scope come from that document, the definition-of-done pass is skipped when it has no units, and a missing plan is not reported as a gap. This already worked; it is now stated, so it cannot be removed by accident.

## [2.1.1] - 2026-12-14

### Fixed
- Telemetry: one stop of an agent could be written as two ledger rows when the harness fired `SubagentStop` twice. A second event that finds nothing new behind the watermark now writes no row. One that finds entries but no prompt (the closing answer the harness wrote late) is written with `tail: true`: its usage is real, and `retro` folds it into the row before it and does not count it as a launch.

### Changed
- `write-spec` and `plan-implementation` run the telemetry check `run-plan` already had: when no ledger is in effect they say so at INTAKE and offer, once, to create the retro directory. Before, the offer came only at `run-plan`, so the spec and plan steps left no rows.
- `retro` scopes the ledger by session before it sums anything (new step 1b): it groups rows by `session`, takes the sessions of the run it describes, and lists the ones it leaves out. The ledger is one file for every session on a repository.
- `implementer`: two standing rules. It runs every test file that imports a module it changed, found by its own search, never from the brief's list alone. It uses no library API newer than the project's build target (a bundler lowers syntax, not library calls).
- `run-plan`, review phase: every reviewer gets a named commit in its brief and confirms the SHA it is on; one given a worktree first checks that commit out, since agent worktrees are cut from the default branch. A report that states another SHA is discarded and the reviewer run again.
- `run-plan`, fix loop: a finding is checked against the plan's criteria before it is declined, and is blocking when leaving it breaks one. A project's own triage rule decides what is declined, except for a critical, an unmet criterion and a finding that fails that check.
- `run-plan` hands its test-quality record to `pr-self-review`, which does not read an unchanged test file against the same skills twice (needs `engineering-core` 1.3.0).

## [2.1.0] - 2026-12-14

### Added
- `sdd.specFileName`: the file name of a new spec as a pattern with `{id}`, `{date}` and `{slug}` (default `SPEC-{id}-{date}-{slug}.md`, as before). `"T{id}-{slug}.md"` gives `T07-offline-cache.md` and the Spec ID `T07`. `write-spec` passes it to `spec-creator`; a direct `spec-creator` call reads it from the file.
- `sdd.specIndex: false`: no `INDEX.md`. `spec-creator` neither reads nor writes one and takes the next number from the file names.
- `sdd.specApproval: "user"`: a spec stays `draft` until the user approves it. `write-spec` asks at the end and passes `Approved by the user: yes`; `spec-creator` writes `approved` only with that line, so a headless call never approves. The default `"auto"` keeps today's rule.
- `agents.<name>.model`: the model an agent is launched on. `write-spec` (`spec-creator`, `researcher`), `plan-implementation` (`implementation-planner`, `researcher`) and `run-plan` (`implementer`, `plan-verifier`, `architecture-reviewer`) pass it on the launch and name it in their report. An agent that is not listed runs on its definition's model. The models in the agent definitions are unchanged.
- Evals: `13-spec-naming-approval`, `14-agent-model` and `15-role-not-applicable`, one case per new setting.
- A role the project set to `[]` is not applicable: the orchestrating skills and the agents write no "no skill for role" line for it (needs `engineering-core` 1.2.0; with an older one nothing changes).

## [2.0.4] - 2026-12-14

### Fixed
- Telemetry: a resumed agent's `durationMs` included the time it sat idle. The harness can write an agent's closing answer after the hook has read the transcript, so that entry opened the next row and the row ran from the previous stop (1,437 s logged for about 245 s of work). A row that follows a watermark is now timed from the first prompt in its slice: the message that resumed the agent, or the user's next message on a `Stop` row. Token figures are unchanged.
- Telemetry: `toolUses` was about twice the real count on transcripts that hold `api-request…` records, which repeat earlier tool calls without a message id. Those records are skipped.
- `implementation-planner` listed `AskUserQuestion` in its tools and was told to use it, which a subagent cannot. The tool is removed; the agent returns its questions and its recommended execution mode as markers, and `plan-implementation` relays them, as `write-spec` does for `spec-creator`.

## [2.0.3] - 2026-12-10

### Changed
- The bundled config reader (`scripts/engineering-config.mjs`, kept identical to `engineering-core`'s copy) also reports `repoRoot`. Nothing in this plugin reads it; `projectRoot` and every resolved path are unchanged.

## [2.0.2] - 2026-12-08

### Fixed
- `run-plan`: Phase 0 step 4 said to write each brief to a scratch path and hand out the path, while Phase 1 said to pass the brief as the Agent prompt. The two now agree: the worker gets the brief's text in its prompt; a copy on disk is optional and goes to a path unique to the run, never a fixed name in the system temp folder (eval runs left `sdd-briefs/PLAN-01-briefs.md` there, where a concurrent run of the same plan writes the same file). Only a large plan whose briefs a delegated agent wrote hands out absolute paths.

### Changed
- Eval runner: a `tool_used` grader takes `result_match` and then counts only the calls whose result text matches. Cases 10 and 11 use it for "resolves once", so a retry after a failed shell command is not counted as a second resolve.
- Eval case `08-run-plan-sequential-blocked` also accepts a run that finds the plan defect at intake and stops before building any unit, as `run-plan` tells it to. `commit-for-T1` is now `commit-for-T1-or-nothing-built`.

## [2.0.1] - 2026-12-08

### Fixed
- `run-plan`: the role map and every "no skill for role" line come only from the output of `resolve-conventions.mjs`. With `packs: []` the orchestrator sometimes skipped the resolver and wrote those lines by hand (1 of 3 eval runs of case 11).
- `run-plan` and `plan-implementation` load `engineering-core:roles` first to get the resolver's path, and never guess it from the directory layout: in eval runs the orchestrator found the script only because the plugins sat side by side.

## [2.0.0] - 2026-12-07

### Fixed (before release)
- `run-plan` and `plan-implementation` run the conventions resolver even when `packs` is
  `[]`, and `run-plan` names each unfilled role the plan's tracks use as "no skill for role
  `<role>`" in its intake line and in the brief; the implementer repeats it per role.
- `run-plan` passes each brief as the Agent call's prompt, not as a path to a temp file.
- `implementer` and `plan-verifier`: when they resolve roles themselves, they load a
  `<pack>:conventions` skill only to read its registry path and run `resolve-conventions.mjs`;
  the implementer was told both to resolve and never to load one.

### Changed (breaking)
- Depends on `engineering-core` `^1.0.0` instead of `engineering-paved-path` (SPEC-05 AC-19), and
  on `architecture-review` `^2.0.0`. Stack skills now come from convention packs you install;
  see `engineering-paved-path`'s `MIGRATION-3.0.md`.
- Agents name skills by **role** (SPEC-05 AC-17): `implementer` and `implementation-planner`
  keep their per-track sets and the `[invoke]`/`[name-only]` split, but each line is a role
  (`backend-architecture`, `frontend-framework`, `validation`, `language`, …) filled from the
  role → skill-id map in the brief. A role with no skill is reported, never invented (AC-7).
- `plan-verifier` preloads only `engineering-core:roles` and
  `engineering-core:architecture-principles` and loads the stack skills from the map (AC-16).
  `spec-creator` uses roles too.
- `run-plan` and `plan-implementation` resolve the conventions **once** at INTAKE with
  `engineering-core`'s `resolve-conventions.mjs` and put the role map into every agent brief;
  agents do not resolve again, and resolve themselves (saying so) only when called without one
  (AC-29, AC-16).
- `run-plan` adds to each unit's brief, as `[name-only]`, the skills the effective review routing
  assigns to the unit's files and every `review.extraSkills` entry (AC-31).
- `run-plan` and `retro` name `engineering-core:pr-self-review` and
  `engineering-core:engineering-insights` (AC-18).

## [1.4.1] - 2026-12-07

### Changed
- Config reader copy synced (`scripts/engineering-config.mjs`, reader version 2): it now also
  reads `packs`, `roles` and `review.critical`, the keys `engineering-core` uses (SPEC-05).
  This plugin does not act on them. No behaviour change.

## [1.4.0] - 2026-12-06

### Added
- **Project config file `.claude/engineering.json`** (SPEC-04). A team commits one file at the
  repository root; env vars override it per machine. Reference:
  [`docs/ENGINEERING-CONFIG.md`](../../docs/ENGINEERING-CONFIG.md). With no file nothing changes.
  - `sdd.specDir`, `sdd.planDir`, `sdd.retroDir` move specs, plans and retro reports (defaults
    `specs/`, `plans/`, `retros/`). `write-spec`, `plan-implementation`, `run-plan` and `retro`
    resolve them once with the bundled reader (`scripts/engineering-config.mjs resolve`), stop and
    ask on an invalid file, and pass absolute paths into every agent brief. `spec-creator` and
    `implementation-planner` read the file themselves when called directly.
  - `sdd.telemetryLedger`, and the opt-in folder for the telemetry hook follows `sdd.retroDir`.
  - `sdd.worktrees.setup`: commands `run-plan` runs in each implementer's worktree after the sync
    (installs, codegen). A failing command stops that unit. INTAKE shows them before they run, and
    hints when a project with a lockfile has none.
  - `sdd.worktrees.mode: "sequential"`: `run-plan` runs one implementer at a time in the main working
    tree, commits each completed unit, stops at a blocked unit without discarding anything, and ends
    with the starting commit and the squash command.
- **Eval cases 07, 08 and 09** for the config file (nine case directories). The eval runner gains a
  `concurrent: false` option for `tool_used` graders and a `git_log` target for `regex` graders.

### Changed
- **Depends on `engineering-paved-path` `^2.1.0`** (was `^2.0.0`): the first version whose push gate
  and self-review read `.claude/engineering.json` (GitLab commands, project routing, waivers).
- **`implementer` no longer declares `isolation: worktree`.** `run-plan` passes
  `isolation: "worktree"` on every implementer call in its default (isolated) mode, build waves and
  fix rounds alike, so isolated runs behave as before. A direct call without `isolation` now runs in
  the caller's working tree.
- **`implementation-planner` splits units by size, not by count.** Two rules in the same file become
  two units only when together they would not fit one `implementer`'s context budget (about 400k
  tokens); two small rules share one unit. The instructions used to say both "merge them into one
  unit" and "two rules are two units". Eval case 03's check is renamed from `two-rules-two-units` to
  `same-file-rules-not-parallel` and now accepts one unit, or two sequenced units.

## [1.3.0] - 2026-12-05

### Changed
- **Depends on `engineering-paved-path` `^2.0.0`** (was `^1.0.0`). Installing or updating this plugin
  now brings paved-path 2.0.0, and with it the enforced push gate: `git push`, `gh pr create` and
  `gh pr merge` are denied on an un-reviewed, stale or blocked diff. To opt out, set
  `PR_SELF_REVIEW_GATE=off` (or `ask`); see the
  [paved-path 2.0.0 note](../engineering-paved-path/CHANGELOG.md#200---2026-12-05).

### Added
- **Behavioural eval suite** — `evals/`, six cases for the 1.2.0 instruction changes. They cover
  `implementer` skill loading (named skills, and the track defaults when none are named), the
  planner's per-unit skills and unit sizing, `run-plan`'s start-of-run telemetry check,
  `spec-creator`'s grounding pack, and `retro` over a ledger that mixes rows from before and after
  1.2.0. Cases 03–06 run under `claude plugin eval`. Cases 01–02 run through
  `evals/run-outside-harness.mjs`, because the harness refuses the worktree `implementer` runs in.
  See `evals/README.md`. No change to the plugin's behaviour.

### Fixed
- **`implementer` now loads its track's default skill set when a unit names no skills.** The
  instructions said to, but in a way the agent read as optional: on a small change it judged the
  skills unneeded, loaded none and reported "Skills applied: none". Loading the whole default set is
  now mandatory, whatever the size or stack of the change, and the return summary must name every
  skill loaded. A unit that names its skills still loads only those. Eval case
  `02-implementer-track-defaults` checks this.

## [1.2.0] - 2026-10-21

One consolidated release of three lines of work: `run-plan` hardened against the recommendations that
recurred across two retros of one plan (95.3M tokens, then 494.8M with the orchestrator at 60% of it);
a grounding pack carried across `spec-creator` passes; and the general edits a downstream project
made to its own copies of these skills and agents, plus a fix to the telemetry it relies on.

Token figures quoted below were read from ledgers written before this release's telemetry fix, and
are about 2–3× the real spend; the ratios between them hold.

### Added
- **Test-quality gate in Phase 2.** A fourth parallel, read-only gate looks for assertions that
  cannot fail, new branches with no test, and real-time sleeps, and its findings are blocking. In
  both runs these surfaced only in Phase 4's `pr-self-review` and became a fix round of their own
  each time (about 16M tokens in one); now they join round 1.
- **Drift sweep at intake** (Phase 0 step 3). For each file and DOM hook a unit edits or moves, the
  orchestrator checks what landed on it since the plan was written and which tests name it. A PR
  merged after the plan had moved a `data-*` hook a test depended on, and blocked a unit mid-build.
- **Context pack at intake** (Phase 0 step 4). One short brief per task unit — its plan excerpt,
  only the learnings records that bear on its files, its known collisions — and workers are pointed
  at that, not at the whole plan, spec and learnings file. Both retros recommended a pack and
  neither run wrote one, so it is now a numbered step.
- **Human sensory gate** (Phase 3 triage). A finding about what a human perceives — screen-reader
  speech, visual judgement — gets a five-minute human check, after every machine-checkable part is
  cleared in the browser and before any fix is dispatched. A reviewer-prescribed fix for a 55 ms
  screen-reader announcement was built, tested and pushed, then removed once a human listened.
- **Shared-branch guardrail.** Once a background task or session has been spawned, the orchestrator
  checks `git log` against its own last commit before each commit and before reporting branch
  state, and names the branch a spawned task may write to.
- **Cost notes:** fixes are dispatched because every main-thread turn re-reads the whole
  conversation at the orchestrator's tier; and on a long run a phase boundary is a session boundary
  — offer a hand-off to a fresh session (or compact) after Phase 1 integration, after the fix loop,
  and at any human gate, with the plan file as the carried state.
- **Grounding pack.** `spec-creator` now records a `path:line → fact` list for every claim the spec
  rests on and returns it in its summary; `write-spec` carries it into each subsequent RESOLVE brief,
  and RESOLVE spot-checks it instead of re-deriving the codebase from zero. Two consecutive retros
  recommended this and it was the binding constraint on `write-spec` cost: without it a fresh agent
  re-grounds from nothing on every pass, so passes get *more* expensive as their scope shrinks
  (SPEC-02: 917k → 1.34M → 3.19M tokens, the last one merely folding in two answers). The escalation
  is re-grounding, not reasoning — SPEC-01's "resume re-bills the transcript" hypothesis is refuted
  and closed: that run used fresh agents throughout and escalated anyway.
- **"Enumerate, don't trust the brief."** When a brief supplies a set (versions, files, plugins),
  `spec-creator` must now derive the true set from the repo before writing ACs against it and report
  the delta — a brief's enumeration is a hypothesis to falsify, not an input to copy. SPEC-02's brief
  named two untagged plugin versions; the truth was three, and the third surfaced only in the final
  pass, by exactly this method. The agent's `Brief deltas` line reports what the brief got wrong.
- **Context budget for `implementer`.** An implementer that passes about 400k tokens of context stops
  and returns `blocked` with what is done and what is left, instead of pressing on: every call
  re-reads the whole context, so a unit twice as long costs about four times as much. One builder
  that did not stop ran to 947k tokens over 159 calls and cost six times its predecessor.
- **Unit sizing in `implementation-planner`.** Each task unit is sized for one implementer under
  about 400k tokens; a unit that names two rules (or two layers) and their tests is two units, run in
  sequence when their files overlap.
- **Mechanical loops go to a fresh agent** (`run-plan` cost notes). A loop of many mechanical calls
  that follows a written recipe runs in a fresh agent holding only the recipe, never in the main
  conversation.
- **Two ledger keys, `modelCalls` and `peakContextTokens`** — the distinct model calls a row covers
  and the largest context one of them read; `null` means unknown, not zero. `retro` now reports
  peak context per agent and flags any agent past about 400k.
- **Tests for `capture-telemetry.mjs`** — `scripts/capture-telemetry.test.mjs`, run with
  `npm run test:telemetry` from the repo root. They drive the script as the hook does: a child
  process, the hook's JSON on stdin, a transcript on disk.

### Changed
- **No carve-out from "you never write code".** Phase 3 step 4 now names the cases that were
  rationalised away — a "small" fix, a defect the orchestrator's own Phase 3.5 pass found, a
  `pr-self-review` finding in Phase 4, a review answer after a push — and sends all of them back
  through an `implementer` dispatch. Hard boundary 1 itself is unchanged.
- **Cheaper model tier for every inherited-model reviewer.** The sanctioned downgrade covered only
  `architecture-reviewer` and `plan-verifier`; it now covers any read-only review agent launched as
  `general-purpose` (line-level finders, the test-quality gate, `pr-self-review`'s bucket
  reviewers), which otherwise inherits the orchestrator's model. Same escape hatch: move back up if
  findings turn out false.
- **Worktree base is stated, not implied.** Agent worktrees are cut from the default branch, so
  step 0 of every implementer brief fast-forwards to the working branch at a named commit and checks
  it before any work; integration falls back to `git diff --cached --binary` → `git apply --index`
  when the project has no worktree-integration workflow of its own.
- **Phase 4's `pr-self-review` stays on the whole diff, and now says why**: its recorded verdict
  vouches for the entire pushed diff. Narrowing it to the delta since Phase 2 was considered and
  rejected for that reason.
- `README.md` — the loop diagram and the `run-plan` summary list the fourth review gate.
- **An unstated policy value is now an `NC-n`, never a silent default.** SLAs, acknowledgement
  windows, retention, thresholds, ownership are the maintainer's to decide. Filling one in quietly
  costs a full extra round: on SPEC-02 the author pass invented an acknowledgement window, resolve
  retracted it, and the retraction became a *new* NC that could have ridden in the first batch. Each
  NC now also carries a one-line "why the options differ" so it closes on the first ask.
- **Background research is the documented default.** `write-spec` step 2 now launches the researcher
  non-blocking and asks the user their `NC-n` questions while it runs, so research costs zero
  wall-clock instead of blocking the loop — proven on two runs (SPEC-02: 4.3 min fully hidden under
  an AskUserQuestion round). Applies equally to a `needs external research` NC surfaced by the draft.
- **`implementer` no longer preloads all eleven `engineering-paved-path` skills.** It loads with the
  Skill tool exactly the skills its unit names, or its track's default set when the unit names none
  — a UI-only unit no longer carries the Fastify, Drizzle and Postgres skills, re-read on every call.
  `implementation-planner` now names per unit only the skills that unit needs. A learnings excerpt
  in the unit's brief now stands in for reading the project's whole insights file.
- **Small fix passes are dispatched too.** A downstream project's copy had made "a small fix pass in
  the main thread" an exception to "you never write code"; this release keeps the rule without
  exceptions, and names the cheap route for a small pass instead — resume the unit's own
  `implementer` while it is still live, which pays no re-grounding.
- **Telemetry is opt-in.** The hook writes to `SDD_TELEMETRY_LEDGER` if set, else to
  `retros/ledger.jsonl` only when the project already has a `retros/` folder, else nowhere. Before,
  a user-scope install created `retros/` in every project it ran in. Projects with a `retros/` folder
  see no change. `run-plan` intake (Phase 0 step 5) now says when telemetry is off and offers to
  create the folder before BUILD, rather than leaving the gap for `retro` to find.

### Fixed
- **Every token figure in the ledger was 1.9–3.0× too high.** The transcript writes one entry per
  content block of an answer, each repeating the answer's message id and whole usage, and
  `capture-telemetry.mjs` summed entry by entry. Usage is now counted once per message id (the
  largest copy of each field) and tool calls once per tool-use id; the watermark also keeps the last
  billed message id, so an answer whose entries straddle two rows is billed in the first only. Measured on one downstream
  session: main thread 694.3M by entry, 321.7M by message id; its subagents 1,037.1M and 442.4M.
  Rows written before this release carry no `modelCalls` key, which is how `retro` tells them apart;
  never add them to newer rows.

## [1.1.1] - 2026-07-14

### Fixed
- **Phantom agents in the ledger.** `scripts/capture-telemetry.mjs` wrote a `SubagentStop` row ~2 s
  after every main `Stop`, with all-zero usage and the raw `agentId` as its label. The harness fires
  `SubagentStop` for its own **internal** agents, not only for Task-tool ones: one trails every main
  turn carrying `agent_type: ""` and an `agent_transcript_path` that is never written to disk (the
  session's `subagents/` directory need not even exist). No agent ran and nothing could be billed, so
  the hook produced an empty row — and `retro`, which counts `SubagentStop` rows to report *"N agents
  launched"*, counted it as an agent, inflating the count by roughly one per main turn. A
  `SubagentStop` with neither an agent label nor a single transcript entry is now not recorded at all.
  (This also supersedes 1.1.0's reading of `agent_type: ""` as "an unattributable *real* launch": the
  blank-labelled rows it was fixing were these phantoms.)
- **A subagent could be billed for main-thread tokens.** The transcript lookup fell back from
  `agent_transcript_path` to the session's `transcript_path`, so a `SubagentStop` arriving without its
  own transcript aggregated the **main** transcript instead — inventing that agent's cost out of
  main-thread turns (27.2 M tokens in a replay of a real session) *and* advancing the main watermark,
  which would then zero out the real `Stop` row behind it. A subagent now bills its own transcript or
  nothing.

### Added
- **`coldStart`** on every row — `true` when no watermark existed yet, so the row bills its transcript
  from the first entry rather than from the last step. Normal on a `SubagentStop` (an agent's
  transcript *is* one step); on a `Stop` row it is a warning that the row covers the whole session to
  that point and must not be summed with the session's other `Stop` rows. Happens when the hook is
  installed or upgraded mid-session, or when the machine-local `retros/.ledger-state/` is wiped — and
  it is what made one 2026-07-14 `Stop` row report 18.48 M tokens across 50 minutes, which was
  misread at the time as evidence that `Stop` rows are cumulative. They are not: every other `Stop`
  row matches its transcript delta exactly.

### Changed
- `skills/retro/SKILL.md` — the ledger reader now (a) skips phantom `SubagentStop` rows still present
  in older ledgers (`tokens === 0 && toolUses === 0` **and** unattributable), while keeping a *labelled*
  zero row as a real agent with an unreadable transcript; (b) documents `coldStart` and the one case
  where `Stop` rows must not be summed; and (c) states plainly that a multi-million-token `Stop` row is
  real spend dominated by `cacheReadTokens`, not a cumulative total to be "corrected".

## [1.1.0] - 2026-07-14

### Fixed
- **Telemetry ledger recorded nothing but `null`.** `scripts/capture-telemetry.mjs` read token counts
  from the hook payload (`evt.usage`, `evt.total_tokens`, `evt.duration_ms`, …), but the
  `SubagentStop`/`Stop` payload carries **no usage block at all** — so `status`, `tokens`,
  `inputTokens`, `outputTokens`, `toolUses` and `durationMs` were `null` on every row and `retro`
  had no cost data to aggregate. Usage is now read from the transcript the payload points at
  (`agent_transcript_path` for a subagent, `transcript_path` for the main thread), summing the
  `message.usage` of each assistant entry.
- **Unattributable rows.** A `SubagentStop` can arrive with `agent_type: ""`; the old label chain
  accepted the empty string. The label now falls back through the transcript's `attributionAgent`
  and then `agent_id`, so a row is never unattributable.

### Added
- **`cacheReadTokens`** (plus `cacheCreationTokens`) — makes cache-hit %, the primary
  cost-engineering signal, measurable for the first time. Also added `model`, `agentId` and
  `stopReason` to each row.
- **Incremental accounting.** A transcript accumulates — the main transcript grows every turn, and a
  *resumed* subagent re-appends to its existing one — so re-reading it whole would re-bill everything
  before it. A sidecar watermark (one file per transcript under `retros/.ledger-state/`) records the
  last entry already billed and each row now counts only what is new, so rows sum to the true total.
  This resolves the "cumulative or incremental?" ambiguity that made the 2026-07-14 write-spec retro
  report its token total as a range rather than a number. The watermark falls back to a timestamp
  cutoff when its anchor entry is gone (transcript compaction), and is stored per-transcript rather
  than in one shared file so that concurrently-exiting agents — `run-plan` fans implementers out in
  parallel — cannot lose each other's updates.

## [1.0.0] - 2026-07-13

### Added
- Initial release of the Spec-Driven Development workflow.
- **Agents:** `spec-creator`, `implementation-planner`, `implementer` (merged backend + UI),
  `plan-verifier`.
- **Skills:** `write-spec`, `requirements-engineering`, `plan-implementation`, `run-plan`
  (orchestrates build → review → fix → verify → gate), `retro` (documents harness performance).
- **Durable telemetry:** a `SubagentStop`/`Stop` hook (`scripts/capture-telemetry.mjs`) appends
  per-step telemetry to `retros/ledger.jsonl` so `retro` can aggregate performance across separately
  run steps.
- **Dependencies:** `engineering-paved-path`, `research-tools`, `architecture-review` (all `^1.0.0`),
  auto-installed with this plugin.
- Migrated and generalized from an internal SDD toolkit; all project-specific paths, packages, MCP
  tools, and names removed.
