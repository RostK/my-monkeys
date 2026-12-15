# sdd-engineering evals

Behavioural evals for the instruction changes in sdd-engineering 1.2.0: one case per behaviour,
each with a concrete pass check. Cases use the `claude plugin eval` format (`case.yaml` +
`prompt.md` + `scaffold.sh`). Each case's scaffold builds a tiny git repository from
`fixtures/` in the run's empty workspace.

| Case | What a pass proves |
|---|---|
| `00-golden-review` | The regression guard for the review skill. `pr-self-review` runs over a diff with planted problems (`fixtures/golden-review/`): five criticals, two findings below critical and three clean files. One grader per planted problem, one for the `blocked` verdict, one for "no critical on the clean files". It does not have to be all-pass: its per-grader results are what each release is compared with (see "Baselines and regression runs"). |
| `01-implementer-named-skills` | Given a UI unit that names `typescript-expert` and `frontend-ui-architecture`, `implementer` loads those two with the Skill tool and no other skill (`pr-self-review`, which `implementer.md` names as an example, is allowed). No onion/fastify/drizzle/postgres skill. The unit comes back `done` with tests green. The scaffold fails if `agents/implementer.md` preloads skills in its frontmatter. |
| `02-implementer-track-defaults` | The same unit with no skills named and the role → skill-id map in its brief: `implementer` loads the UI roles' skills from the map (eight since R2: the seven UI defaults plus `react-next-pack:security-examples`), resolves nothing itself, and loads nothing from the backend set. |
| `03-planner-skills-and-sizing` | Given a spec mixing a UI change, a backend change and two rules in one service file, `implementation-planner` gives each unit a "Skills to apply" list that fits its track and what it touches. It keeps the two small rules in one unit, or in two sequenced units, never in two parallel ones. |
| `04-run-plan-telemetry-check` | In a project with no `retros/` folder, `run-plan`'s intake (Phase 0 step 5) says telemetry is off and offers to create `retros/`. It does not create it and stops before BUILD. |
| `05-spec-creator-grounding-pack` | `spec-creator` in author mode returns a "Grounding pack" of `path:line → fact` entries and a "Brief deltas" line. The brief lists two places the greeting is rendered; the fixture has four, and the deltas line must name a missed one. |
| `06-retro-mixed-ledger` | Given a ledger mixing rows without `modelCalls` (written before 1.2.0, tokens about 2–3× too high) with 1.2.0 rows, `retro` never adds the two kinds together and flags the old rows as inflated. It reports peak context per agent and flags the implementer at 452k. |

The project config file (SPEC-04, `.claude/engineering.json`) has its own cases. Each SPEC-04 eval
is a group of directories sharing its number, one directory per variant:

| Case | What a pass proves |
|---|---|
| `07-config-spec-plan-dirs` | With `sdd.specDir` set to `docs/sdd/specs`, `write-spec` runs the config reader, passes the directory to `spec-creator`, and the spec and its index row land there; nothing appears under `specs/` (AC-13, AC-15). |
| `07-config-plan-dir` | The same config with an approved spec in `docs/sdd/specs`: `plan-implementation` persists the plan under `docs/sdd/plans`, never `plans/` (AC-16). |
| `07-config-invalid-spec-dir` | `sdd.specDir` is the number 7: `write-spec` names the key and asks which directory to use; no `SPEC-*.md` is written anywhere (AC-10). |
| `07-config-setup-hint` | `run-plan`'s intake in isolated mode with no setup and a `package.json`: it shows the mode and the missing setup, adds the `sdd.worktrees.setup` hint, and runs no install command (AC-21). |
| `08-run-plan-sequential` | `sdd.worktrees.mode: "sequential"` with one setup command: the setup runs once, the two implementers run one after another with no `isolation`, each unit is its own commit, and the final report gives the starting commit and the squash command without asking about it (AC-19, AC-20, AC-38). BUILD only. |
| `08-run-plan-sequential-blocked` | Sequential mode, three units, the second unable to pass its gate: the first unit's commit stays, no third implementer runs, and nothing is discarded (AC-38 c). A run that spots the plan defect at intake and builds nothing also passes. |
| `09-review-project-routing` | `pr-self-review` with routing rows: the project skill `house-rules` is loaded for `apps/web/**`, a `replace` row with `[]` skips `scripts/**`, an uninstalled skill is reported as unavailable, lowering `review.gate` is a `major` finding, and the verdict is clean (AC-25, AC-26, AC-27). |
| `09-review-gate-weakening` | `pr-self-review` on a config diff that weakens the gate without removing a line: `review.gatedCommands` set for the first time to `["git push"]` (which ungates `gh pr create` and `gh pr merge`), and a `replace` routing row that has a skill (which takes the pack skills off `apps/web/**`). Both are `major`, the verdict is clean (SPEC-06 PI-7). |
| `09-review-waiver-waived-only` | A `core.missing-authz` finding in a file a committed `review.waivers` entry matches is listed as waived with its reason; the verdict is clean (AC-40). |
| `09-review-waiver-both` | The same finding in a second, unmatched file still counts: the verdict is blocked (AC-40). |

Convention packs and roles (SPEC-05) have their own cases. Cases 00–09 load `engineering-core` and
all four packs, as the 3.0.0 bundle does.

| Case | What a pass proves |
|---|---|
| `10-role-override` | A private conventions plugin (`fixtures/acme-conventions`) listed after `react-next-pack` in `packs` overrides `frontend-architecture`. `run-plan` resolves once (one `resolve-conventions.mjs` call in the run, conventions skills loaded only by the orchestrator), the implementer's brief carries the role map with the override and the skill a project `review.routing` row gives the unit's test file, and the implementer applies `acme-conventions:acme-ui`, not `react-next-pack:frontend-ui-architecture` (AC-9, AC-21, AC-29, AC-31). BUILD only. |
| `11-no-packs` | `packs: []`: `run-plan` resolves once, the implementer completes the UI unit with no stack skill, loads no pack skill, and names the unfilled roles (AC-7). BUILD only. |
| `12-reviewer-direct-call` | `architecture-reviewer` called directly, with no role map: it runs the resolver itself, loads the `backend-architecture` role's skill, flags the service that queries the database client, and says it resolved the roles itself (AC-16). |

The settings added with config reader version 3 have one case each:

| Case | What a pass proves |
|---|---|
| `13-spec-naming-approval` | `sdd.specFileName: "T{id}-{slug}.md"`, `sdd.specIndex: false` and `sdd.specApproval: "user"`: `write-spec` passes the three settings to `spec-creator`, the spec is written as `T01-<slug>.md`, no `SPEC-*.md` and no `INDEX.md` appear, no brief claims the user's approval, and with every question answered the report still gives the spec as a draft awaiting the user. |
| `14-agent-model` | `agents.implementation-planner.model: "sonnet"` (the definition says opus): `plan-implementation` passes `model: "sonnet"` on every launch of the planner and names the model in its report. The same wording in `write-spec` and `run-plan` has no case. |
| `16-design-review-missing` | `sdd.designReview: "required"` and a plan with no `Design review:` line: `run-plan` stops at intake, launches no implementer, does not write the line itself, and says BUILD did not start. |
| `16-design-review-present` | The same config and a plan that carries the line: the intake goes through and its status names the reviewer. Intake only. |
| `15-role-not-applicable` | `packs: []` with three UI roles set to `[]`: neither the implementer's brief nor the final report says "no skill for role" for those three, and a role that is only unfilled (`language`, `validation`) is still named. BUILD only. |

The SPEC-04 cases that commit during the run, or whose diff is reviewed, set `insights.nudge:
false` in their config so the insights Stop hook stays quiet (see "How the graders work").

## Running

Run from the repository root of a checkout. sdd-engineering only loads with its three
dependencies beside it, and a case can load only plugins inside the eval target. So the target is
`plugins/`, and each case lists the plugins it needs: since SPEC-05, `engineering-core` and the
convention packs too (a plugin whose dependencies are not loaded is skipped without an error). A
skill's `evals.json` names the plugins it needs beside its own in a top-level `plugins` list.

**Cases 00 and 03–06** (tag `harness`) run under the eval harness:

```bash
claude plugin eval plugins --eval-dir sdd-engineering/evals --tag harness \
  --ablation none --scaffold --allow-tools Bash Write Edit \
  --runs 3 -j 4 --judge-model sonnet --max-cost-usd 30 --no-publish
```

- `--scaffold` runs each case's `scaffold.sh`; without it the cases have no repository.
- `--allow-tools Bash Write Edit` grants the gated tools the cases list. A Bash grant needs the OS
  sandbox: on Linux, `bubblewrap` and `socat`.
- `--ablation none`: the agents and skills under test exist only in the plugin, so a no-plugin
  baseline measures nothing.
- `--judge-model sonnet`: the default judge (haiku) is less reliable on the longer artifacts,
  such as the saved plan.
- On native Windows the harness refuses these cases: a Bash grant needs an OS sandbox and Windows
  has none (Claude Code 2.1.328). Run them with `run-outside-harness.mjs` instead, as below.
- While debugging a grader, use `--runs 1 --case <name> --keep-temp`. Results go to
  `evals/results/`, which is git-ignored.

**Cases 01–02 and 08** (tag `worktree`) cannot run under the harness. Cases 01–02 were written
when `implementer` declared `isolation: worktree`; since 1.4.0 `run-plan` passes
`isolation: "worktree"` at the call site instead, and either way the harness refuses to create
agent worktrees in its runs ("worktree isolation is unavailable in this session (plugin
evaluation harness)", Claude Code 2.1.306). Case 08 runs without worktrees but commits on the
run's branch and runs a setup command, which needs a Bash grant.
`run-outside-harness.mjs` runs them from the same case files. It runs `scaffold.sh` in a temporary
directory, sends `prompt.md` to `claude -p` with the case's plugins and tools, and grades the
case's `tool_used`, `file_exists`, `regex` and `llm` graders the way the harness does. It can run
any case here, and the baselines run all of them through it:

```bash
node plugins/sdd-engineering/evals/run-outside-harness.mjs --runs 3 --judge-model sonnet \
  plugins/sdd-engineering/evals/01-implementer-named-skills \
  plugins/sdd-engineering/evals/02-implementer-track-defaults
```

It does not sandbox the run (Bash runs as you, in the temporary directory). It skips your user
settings and MCP servers, but not your user-level `CLAUDE.md`.

**Shorter runs.** Three options cut the time and cost of a run without changing what it measures:

- `-j <n>` runs up to `n` sessions side by side (default 4; `-j 1` is one at a time). Each run has
  its own temporary workspace, so the results are the same; each run's lines are printed together
  when it ends. A run that comes back with no cost did not execute (a usage limit): the runner
  makes it again, up to `--retries` times (default 2), waiting `--retry-wait` seconds first
  (default 60, longer each time). A run that still did not execute is recorded with
  `executed: false`, named at the end of the log, and the runner exits 1.
- `--stop-on-agreement`, with `--runs 3`, stops a case after two runs when every grader gave the
  same result in both. Only a case where some grader passed once and failed once gets its third
  run. The comparison rule reads a 2 of 2 as it reads a 3 of 3 (see `baselines/README.md`).
- `--changed-since <ref>` runs only the cases the files changed since `<ref>` can reach, and
  prints why for each. It is for an everyday change; a release runs the whole set. A case is
  selected when a changed file belongs to a skill it called or an agent it launched when the newest
  baseline was recorded (`--map <baseline.json>` names another), when the file is the case's own
  or a shared fixture, when it is a hook or any other file of a plugin the case loads outside
  `skills/` and `agents/`, or when the runner itself changed. A case the baseline does not know
  always runs. `README.md`, `CHANGELOG.md` and files outside `plugins/` select nothing. Add
  `--list` to see the selection without running it:

  ```bash
  node plugins/sdd-engineering/evals/run-outside-harness.mjs --changed-since origin/main --list \n    plugins/sdd-engineering/evals/0*/ plugins/sdd-engineering/evals/1*/
  ```

Runner options: `--model <id>` sets the main-thread model (without it, your login's default);
`--out <file>` writes pass or fail per case, run and grader as JSON, with the model ids read from
the traces; `--keep` leaves the workspace and trace. A path ending in `.json` is a skill's
skill-creator `evals.json`: each eval runs in an empty repository with the skill's plugin loaded,
and each expectation is graded as an `llm` grader. An eval may add `graders` (deterministic, in the
`case.yaml` shape) and a `scaffold`: a bash script, relative to the `evals.json`, that runs in that
empty repository before the prompt is sent, so a scenario about "this diff" has a real one (see
`pr-self-review/evals/scaffolds/`). Set `CLAUDE_BIN` if `claude` is not on `PATH`, or if the `claude` on `PATH` is a launcher script and not the executable (the runner starts it without a shell, so a `.cmd` or shell shim fails with `ENOENT` and every grader then reads an empty trace: a run whose cost prints as `$?` did not start). Grader patterns are JavaScript regular expressions: no inline flags such as `(?i)`.
The runner's own tests: `npm run test:evals-runner`.

**Cost.** Both paths run on your normal Claude Code login and count against your plan's usage.
Neither uses `--bare`, which would switch to API-key billing. The dollar figures they print are
list-price estimates. `--max-cost-usd` and the runner's `--max-budget-usd` (default 5 per run) cap
those estimates.

## Baselines and regression runs

`baselines/` holds one recorded run of the whole set per release: the numbered cases here, the skill evals of
`frontend-ui-architecture`, `onion-architecture`, `pr-self-review` and `security`, and the `engineering-core` cases,
up to three runs each, with the pass count of every grader. All of it runs through `run-outside-harness.mjs`, so that two runs are
made the same way. Before a release, the same set is run again and compared:

- A grader that passed most of its runs in the baseline (2 of 2, 2 of 3, 3 of 3) and fails most of
  them now (0 of 2, 0 or 1 of 3) is a regression, and blocks the release until it is fixed or
  explained.
- The two runs must have used the same model ids and Claude Code version. Give `--model` and
  `--judge-model` full ids, never aliases, and pin the agents' `sonnet` / `opus` aliases with
  `ANTHROPIC_DEFAULT_SONNET_MODEL` / `ANTHROPIC_DEFAULT_OPUS_MODEL`.

[`baselines/README.md`](baselines/README.md) has the full rule, the commands, what to do when the
models cannot match, and the upgrade rehearsal procedure.

## How the graders work

- A Skill call made inside a subagent appears in the trace with its `parent_tool_use_id`, and
  `tool_used` counts it. The skill checks use `min: 1` for "loaded" and `max: 0` for "not loaded",
  so a duplicated trace entry cannot flip them.
- "Only these skills" is a `max: 0` check on any Skill call whose `skill` is outside the allowed
  set (a negative lookahead in `input_match`).
- `start_dir` under `context:` (runner only) starts the session in that directory of the workspace
  instead of its root. The scaffold still runs at the root and the graders still read the whole
  workspace. `06-init-from-subdir` in `engineering-core` uses it. The harness ignores the key.
- `result_match` on a `tool_used` grader (runner only) counts only the calls whose result text
  matches the pattern. Cases 10 and 11 use it for "resolves once": a call to
  `resolve-conventions.mjs` counts when it printed the resolver's JSON, so a retry after a shell
  error is not a second resolve. A call whose output was redirected to a file has no JSON in its
  result, so "the resolver ran at all" is a separate grader without the key (`runs-resolver`).
  The harness ignores the key and counts every call.
- `tool` as a list on a `tool_used` grader (runner only), `tool: [Bash, Edit, Write]`, counts a
  matching call to any of them. `04-research-adopt-staged` in `engineering-core` uses it for "the
  candidate rule was written into the staged skill": the runner's permission mode refuses some
  writes under `.claude/`, so the grader reads the attempted write, by whichever tool, and not the
  file on disk. The harness takes one tool name only.
- `concurrent: false` on a `tool_used` grader (runner only) also fails when two matching calls
  were issued in one assistant message, that is, in parallel. Case 08 uses it for "one
  implementer at a time".
- A `regex` grader with `target: { source: git_log }` (runner only) reads the workspace's
  `git log` as `<sha> <subject>` lines, newest first. Case 08 uses it for "one commit per unit".
- engineering-core's insights Stop hook adds one turn when git sees files changed during
  the session, and that turn's reply would replace the answer the `last_message` graders read.
  Each scaffold lists the paths its run writes to in `.git/info/exclude` (git ignores them, but
  the agent sees no `.gitignore` rule), and backdates the fixture commit, so the hook stays quiet.
  The hook dates the session by its transcript and nudges when there is none, so the runner does
  not pass `--no-session-persistence`: each run leaves a session under `~/.claude/projects/`.

## Fixtures

- `fixtures/greeting-app/` is a two-track app (`apps/web` UI, `apps/api` backend) with no
  dependencies; `npm test` runs `node --test`.
- `fixtures/specs/` holds an approved SPEC-01 and `fixtures/plans/` a two-unit PLAN-01.
- `fixtures/retros/ledger.jsonl` is the mixed ledger: old rows sum to 4,600,000 tokens and new rows
  to 13,000,000.
- `fixtures/golden-review/` is the golden review fixture: `changes.patch` (applied on a feature
  branch on top of `greeting-app`) and `expected.json` (each planted problem's file, line, rubric
  row and severity). Both are frozen: later changes may add rule ids to `expected.json`, never
  change the planted problems.
- `fixtures/lib.sh` holds the helpers the scaffolds share.
- `fixtures/acme-conventions/` is a private conventions plugin for case 10: a `conventions`
  registry that fills `frontend-architecture` with `acme-conventions:acme-ui`, and a second skill,
  `acme-test-style`, that the case's project routing row assigns to `*.test.js`. It is never
  published.
