# pr-self-review

A local **pre-PR gate**. Before code leaves the machine, it reviews the current diff by
reusing the installed skills as the rubric — each changed file goes to the skills the active
convention packs and the project route it to, with engineering-core:security across all of
them — and **blocks the push / PR when any critical is found**. The goal: verify changes locally
*before* opening a pull request.

## How it fits together

| Piece | Role |
|---|---|
| `SKILL.md` | The orchestrator Claude follows: scope → project instructions → route → fan-out review → severity → record → report. |
| `references/skill-routing.md` | How to read the merged routing rows (packs, then the project) and what reviews a file no row matches. |
| `references/severity-rubric.md` | The four severity levels, the two core critical rules, how packs and the project add to them, and how project rules interact with it. |
| `../../scripts/resolve-conventions.mjs` | Merges core defaults, each active pack's registry and the project file into the effective roles, routing and critical rules (see `engineering-core:roles`). |
| `hooks/pr-gate.mjs` | `PreToolUse` hook (matcher `Bash\|PowerShell`) that stops a gated command (by default `git push`, `gh pr create`, `gh pr merge`) when the diff is un-reviewed, stale, or critical-blocked. Also the `record` writer for the verdict. |

## The gate

The hook is registered as a `PreToolUse` hook with matcher `Bash|PowerShell` in the plugin's
`hooks/hooks.json`, alongside the `engineering-core:engineering-insights` Stop hook. It
follows the same "a hook can't call a skill — it blocks and injects an instruction" pattern:
on a stopped command Claude runs `/pr-self-review`, records a clean verdict, then retries the
command.

### Project config

The gate and the review read the project config file `.claude/engineering.json` at the
repository root: the mode (`review.gate`), the base (`review.baseBranch`), the gated commands
(`review.gatedCommands`), extra review skills and routing rows, and critical-rule waivers. Every
key, its default and its environment override are in
[`docs/ENGINEERING-CONFIG.md`](../../../../docs/ENGINEERING-CONFIG.md). An environment variable
wins over the file. With no file, everything below holds as written.

### Modes

The mode comes from `review.gate`, or from the environment variable `PR_SELF_REVIEW_GATE`,
which wins over the file.

| Value | Behaviour on a gated command with an un-reviewed, stale, or blocked diff |
|---|---|
| `enforce` | The command is denied. **This is the default** (variable unset or empty). |
| `ask` | The user is asked to confirm the command, with the same reason text. |
| `off` | No command is gated. The hook exits before it reads anything or runs `git`. |

- An unrecognised value (a typo such as `strict`) behaves as `enforce` and prints one warning.
  Only the explicit `off` turns the gate off.
- To **opt out**, set `PR_SELF_REVIEW_GATE=off`. To **soften** it, set `PR_SELF_REVIEW_GATE=ask`.
- **Where to set it:** in the environment Claude Code is started with (for example, export it in
  your shell profile, or set it for the process that launches Claude Code). A prefix on the
  command itself, `PR_SELF_REVIEW_GATE=off git push`, has **no effect**: the hook is not a child
  of that command, so it never sees the variable. The same holds for `PR_SELF_REVIEW_BASE`.
- **Or commit it for the project:** set `review.gate` in `.claude/engineering.json`. The `env`
  block of `.claude/settings.json` (`{ "env": { "PR_SELF_REVIEW_GATE": "ask" } }`) also reaches
  the hook (checked on Claude Code 2.1.328), and because it arrives as an environment variable
  it **wins over** `review.gate`. Use one place per project: the config file for the team's
  choice, an environment variable (your shell, or `.claude/settings.local.json`) for one
  machine's override.
- **Headless and CI sessions** (`claude -p` in a pipeline, a bot that pushes) have no one to run
  `/pr-self-review`, so under the default their pushes are denied. Such setups must set
  `PR_SELF_REVIEW_GATE=off`.

### What is gated

- The effective `review.gatedCommands` (env `PR_GATE_COMMANDS`): by default `git push`,
  `gh pr create` and `gh pr merge`. Setting it replaces that list, for example
  `["git push", "glab mr create", "glab mr merge"]` on GitLab; `[]` gates nothing.
- A command matches only at a **command position**: at the start of the command string or after
  a shell separator (`;`, `&`, `&&`, `|`, `||`, `(`, `$(`, a backtick, a newline), allowing
  leading whitespace, the shell words `then`, `do`, `else`, `time`, `!` and `{`, and
  `NAME=value` assignments. So `cd app && git push`, `FOO=1 git push -u origin x` and
  `if npm test; then git push; fi` are gated, while `git commit -m "fix git push docs"` and
  `echo "git push"` are not.
- git's own options may stand between `git` and `push`: `git -C ../app push`,
  `git -c key=value push` and `git --no-pager push` are gated. The review that counts is still
  the one recorded for the project directory, not for the directory `-C` names.
- A command run through a wrapper (`sudo git push`, `env X=1 git push`, `xargs`) is not gated.
- `git push --dry-run` is still gated. A line that starts with `git push` inside a heredoc body
  also still matches; `ask` mode keeps that cheap.
- A command handed to another shell as a string (`bash -c "git push"`) is **not** gated. The
  gate is a guardrail, not a lock.
- A critical the team judges acceptable (say, a deliberately public webhook reported as an
  endpoint missing authorization) can be accepted by a `review.waivers` entry naming the rule id
  (`core.missing-authz`), the files and a reason. The finding is then listed as waived and does
  not block; adding the waiver is itself a `major` finding in the review that contains it.

### Base branch

The review scope is measured against a base, resolved in this order:

1. `PR_SELF_REVIEW_BASE`, when set (same rule as above: in the environment Claude Code is
   started with);
2. otherwise `review.baseBranch` in `.claude/engineering.json`, when set;
3. otherwise the first of `main`, `origin/main`, and the branch `origin/HEAD` points to (the
   remote's default branch) that resolves to a commit.

When nothing resolves, or the variable names something that does not resolve, the gate does
**not** treat the scope as empty. In `enforce` / `ask` it stops the command with a
"base not found" reason that names the setting. `record` uses the same resolution and
prints the base it used; with no base it writes nothing and exits non-zero with the same reason.
A repository whose main line is `master` or `develop` with no usable remote default therefore
needs `review.baseBranch` (or `PR_SELF_REVIEW_BASE`) set.

## State

`<git-dir>/claude/pr-self-review-state.json` holds the last verdict and the hash of the reviewed
scope. `<git-dir>` is what `git rev-parse --git-dir` returns for the project directory, so
**each worktree has its own state**: a review recorded in one worktree does not satisfy another.
`record` creates the directory. Nothing is written in the working tree, so the file cannot be
committed and needs no `.gitignore` entry.

Earlier versions wrote `.claude/.pr-self-review-state.json`. That file is no longer read or
written; you can delete it (and its `.gitignore` entry).

The scope is identified by **content**, not by diff text: a hash over the merge-base of the base
and `HEAD` plus, for every path that differs from that merge-base in the working tree or is
untracked and not ignored, the path and the git blob id of its current content (or a deletion
marker). Consequences:

- **Review, commit, push works.** Committing the reviewed changes unchanged keeps the review
  valid.
- Any content change after the review makes it **stale** and forces a re-run. That includes an
  edit to a still-untracked file, a changed binary file, and an amended commit with different
  content.
- When no path differs there is nothing to review, and the command is allowed.
- Computing the hash only reads: it does not touch the index, the working tree, or any ref.

The hash algorithm lives only in `pr-gate.mjs` so the writer (`record` mode) and the reader
(hook mode) can never drift.

## Project instructions outrank the skills

Before it classifies anything, the review reads the project's own instructions for the changed
files: root and nested `CLAUDE.md` / `AGENTS.md`, and `.claude/rules/*.md` (with any path
scoping they declare; the most specific path wins). A routed skill's finding that contradicts
an applicable project instruction is not counted as a finding. It may appear on an
informational "Project rule overrides skill default" line that names the rule's file.

This covers conventions only (layout, naming, structure, style). A leaked secret, or an endpoint
missing authorization or open to injection / IDOR, stays `critical` and keeps blocking whatever
a project rule says; the finding names the conflicting rule and its file so a person decides.

## Known tradeoffs

- **Local-only.** It gates local git/gh commands; it cannot block a merge done from GitHub's web
  UI. It enforces "review before the PR exists/updates."
- **Fail-open on its own errors.** If the hook itself errors (malformed input, git missing) or
  the project is not in a git repository, it exits 0 and allows the command — a hook bug must
  never strand the user. An unresolved base and an unreadable state file are not errors of this
  kind: the gate stops the command and says why. The review is a guardrail, not a hard lock.
- **On by default.** Every session with the plugin enabled is gated unless
  `PR_SELF_REVIEW_GATE` says otherwise, including sessions that never ran `/pr-self-review`.

## Manual use

`/pr-self-review` runs the same review on demand — useful to pre-flight a branch before you even
reach for `git push`. It works in every gate mode, `off` included.

## Configuration

The project config file `.claude/engineering.json` holds the team's settings (`review.*` keys);
see [`docs/ENGINEERING-CONFIG.md`](../../../../docs/ENGINEERING-CONFIG.md). Its environment
overrides are read from the environment Claude Code is started with:

- `PR_SELF_REVIEW_GATE` — `enforce` (default), `ask`, or `off`. See [Modes](#modes).
- `PR_SELF_REVIEW_BASE` — overrides the base branch for the review scope. Default: the first of
  `main`, `origin/main`, and the branch `origin/HEAD` points to. See [Base branch](#base-branch).
- `PR_GATE_COMMANDS` — the gated commands, as a JSON array (`["git push","glab mr create"]`) or
  one command.
