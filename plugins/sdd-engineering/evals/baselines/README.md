# Eval baselines

A baseline is a recorded run of the eval set at one commit: which graders passed, in how many of
its runs (three, or two when both agreed), with which models. Each release is compared with the baseline before it, so a change
that makes the review or the SDD agents worse is seen before it ships.

Files are named `BASELINE-<date>-<short sha>.json`. The sha is the commit the run was made on.

## What a baseline covers

Up to three runs each (see "How many runs") of:

| Set | How it runs |
|---|---|
| Cases `00`–`16` | `run-outside-harness.mjs` |
| The skill evals of `frontend-ui-architecture`, `onion-architecture`, `pr-self-review` and `security` (since SPEC-05 R2: `plugins/react-next-pack/…`, `plugins/node-backend-pack/…`, `plugins/engineering-core/skills/<skill>/evals/evals.json`) | `run-outside-harness.mjs`, one `llm` grader per expectation, named `expectation-<n>`, plus each eval's own named graders |
| The `engineering-core` cases `01`–`07` (since SPEC-06: `plugins/engineering-core/evals/`), recorded as `engineering-core/<case>` | `run-outside-harness.mjs`, with `ENGINEERING_SETUP_FIXTURES` set as `plugins/engineering-core/evals/README.md` says |

**The whole set goes through one runner.** Baselines are recorded on the maintainer's Windows
machine, where `claude plugin eval` refuses any case that grants Bash: it needs an OS sandbox, and
native Windows has none (checked 2026-12-03, Claude Code 2.1.328). `run-outside-harness.mjs` grades the
same case files with the same grader types, so every case runs through it, and a comparison is
between two runs made the same way. A harness run (Linux, macOS or WSL) is a different path: do not
compare its results with a baseline recorded here. The runner does not sandbox the run; Bash runs as
you, in a temporary directory.

## How many runs

A case is run three times, or twice when the two runs agree on every grader
(`--stop-on-agreement`). The rule below asks one thing of a grader: does it pass most of its runs.
Two passes or two fails answer that whatever a third run would say, so the third run is made only
for a case where some grader passed once and failed once. A grader's entry is then `2/2`, `0/2` or
`x/3`. Baselines up to `BASELINE-2026-12-14-9de2fd8` were recorded with three runs of every case.

The runs of the whole set go side by side (`-j`, default 8). A run that did not execute (no cost:
a usage limit) is made again by the runner; a baseline is not recorded while the log names a run
that did not execute.

A baseline file records:

- `commit`, `date`, `claudeCodeVersion`;
- `models`: the ids actually used by the main thread, by each subagent and by the judge. They are
  read from the runs' traces, not copied from the command line;
- `requested`: the model ids and alias variables the run was started with;
- per case, per grader: `passed` of `runs`;
- `costUsd`: the list-price estimate of the whole run.

## Same models on both sides

Three models decide a result: the main thread's, the agents' and the judge's. A comparison is valid
only between two runs whose recorded model ids and Claude Code version are identical.

- **Main thread and judge.** Always give full model ids, never aliases: `--model <id>` and
  `--judge-model <id>`. Without `--model` the main thread runs on whatever the login defaults to.
- **Agents.** The agents' frontmatter says `model: sonnet` or `model: opus`. These aliases move when a
  new model ships, and the plugin files keep them: writing full ids there would change what ships
  to users only to make a test repeatable. For a run, pin what the aliases resolve to with Claude
  Code's alias variables (documented under "Environment variables" on
  <https://code.claude.com/docs/en/model-config>):

  | Variable | Pins the alias |
  |---|---|
  | `ANTHROPIC_DEFAULT_SONNET_MODEL` | `sonnet` |
  | `ANTHROPIC_DEFAULT_OPUS_MODEL` | `opus` |
  | `ANTHROPIC_DEFAULT_HAIKU_MODEL` | `haiku` |

  Checked against the documentation on 2026-12-03 (Claude Code 2.1.328). The documentation names
  the variables and what each alias maps to. It does not say that they apply to an alias in a
  subagent's frontmatter, or that they apply on a claude.ai subscription login. So the variables are set, and the
  recorded ids are what counts: if a run's trace shows an id other than the pinned one, the pin did
  not hold for that path, and the baseline still records what ran.

  Do not use `CLAUDE_CODE_SUBAGENT_MODEL` for this. It is a default for subagents with no model of
  their own; it does not override frontmatter unless `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` is set,
  and then every agent runs on one model, which is not what users get.
- **When the ids cannot match** (a model was retired, Claude Code was upgraded, an alias could not
  be pinned): first re-run the **baseline commit** with the current models, in a worktree at the
  commit the baseline records, and compare against that re-run. Results are never compared across
  models.

## Comparison rule

Applied at every plan's release gate.

1. Re-run the same set on the integrated tree, with the model ids and Claude Code
   version the baseline recorded (or against a baseline re-run, as above).
2. A grader that passed **most of its runs** in the baseline (2 of 2, 2 of 3 or 3 of 3) and fails
   **most of its runs** now (0 of 2, 0 of 3 or 1 of 3) is a regression. For three runs on both
   sides this is the earlier wording: at least 2 of 3 before, at most 1 of 3 now. It blocks the release until it is fixed or explained in the pull request.
3. A grader whose expectation the plan itself rewrites is excluded for that run. Each plan names
   those graders up front, before the run.
4. Each plan commits its own run here as the next baseline.

A baseline does not have to be all-pass. It records what the review and the agents actually do at
that commit; a grader that fails every run in the baseline cannot regress, only improve.

The golden case's patch and `fixtures/golden-review/expected.json` are frozen. A later plan may
change the case's plugin list and add rule ids to `expected.json`, never the planted problems.

## Commands

From the repository root, with `<main>`, `<judge>`, `<sonnet>` and `<opus>` replaced by full model ids.
Set `CLAUDE_BIN` to the `claude` executable if it is not on `PATH`.

Run from Git Bash on Windows (the scaffolds are bash scripts). `--max-budget-usd` caps each run's
list-price estimate; the judge's calls are outside that cap.

```bash
export ANTHROPIC_DEFAULT_SONNET_MODEL=<sonnet> ANTHROPIC_DEFAULT_OPUS_MODEL=<opus>

# Cases 00–16 (the globs take every numbered case directory).
node plugins/sdd-engineering/evals/run-outside-harness.mjs --runs 3 --stop-on-agreement --max-budget-usd 5 \
  --model <main> --judge-model <judge> --out cases.json \
  plugins/sdd-engineering/evals/0*/ plugins/sdd-engineering/evals/1*/

# The four skill evals.
node plugins/sdd-engineering/evals/run-outside-harness.mjs --runs 3 --stop-on-agreement --max-budget-usd 2 \
  --model <main> --judge-model <judge> --out skills.json \
  plugins/react-next-pack/skills/frontend-ui-architecture/evals/evals.json \
  plugins/node-backend-pack/skills/onion-architecture/evals/evals.json \
  plugins/engineering-core/skills/pr-self-review/evals/evals.json \
  plugins/engineering-core/skills/security/evals/evals.json
```

The `engineering-core` cases have their own command, in `plugins/engineering-core/evals/README.md`: they
need a prepared copy of the fixture seam.

The golden case must produce a full matrix (a result for every grader) in every run made. If a run
ends without a report, fix the run, not the baseline.

## Upgrade rehearsal

Each plan's maintainer actions run this before the release merges. It checks what an existing user
sees when the marketplace moves from the last release to the new one.

1. In a scratch project, add a checkout of this repository **at the last released commit** as the
   marketplace, and install `sdd-engineering` (which brings its dependencies).
2. Switch that checkout to the release branch and update the marketplace.
3. Check:
   - every plugin loads at the expected version, with no dependency error;
   - the skill listing has the expected IDs;
   - an un-reviewed `git push` is handled once, as the release intends;
   - the insights nudge appears once;
   - with no config file, the spec directory is the default.
4. Record the result in the release pull request.
