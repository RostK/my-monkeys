---
name: pr-self-review
description: "Local pre-PR self-review. Reviews the current diff by routing each changed file to the matching project skills — UI files through the frontend skills (engineering-paved-path:frontend-ui-architecture, engineering-paved-path:react-best-practices, engineering-paved-path:next-best-practices, engineering-paved-path:react-testing-library), backend & domain files through the backend skills (engineering-paved-path:onion-architecture, engineering-paved-path:fastify-best-practices, engineering-paved-path:drizzle-orm-patterns, engineering-paved-path:postgresql-table-design), and engineering-paved-path:zod / engineering-paved-path:typescript-expert / engineering-paved-path:security across both — after reading the project's own instructions (CLAUDE.md, AGENTS.md, .claude/rules/), which win over skill defaults on conventions. It assigns each finding a severity and records a clean / blocked verdict (blocked when any critical is found). The plugin's push gate reads that verdict: while the gate mode is `enforce` (the default) or `ask`, a git push / gh pr create / gh pr merge on an un-reviewed, stale, or blocked diff is denied or held for confirmation; with PR_SELF_REVIEW_GATE=off nothing is gated and the review runs only on demand. Use this skill WHENEVER about to push a branch, open or update a pull request, or when asked to self-review, pre-flight, or sanity-check local changes before they leave the machine — even if the word 'review' isn't used."
when_to_use: "Trigger phrases: 'self-review', 'review my changes before I push', 'pre-PR check', 'pre-flight the diff', 'is this branch ready to push', 'run pr-self-review', 'check the diff against our skills', 'gate the PR'. Also when the push gate (mode `enforce` or `ask`, not `off`) has stopped a git push / gh pr create / gh pr merge because the diff is un-reviewed, stale, or critical-blocked."
version: 1.0.0
---

# PR Self-Review

Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on conflict; this skill fills gaps.

Catch problems **locally, before code leaves the machine**. This skill reviews the current
diff by reusing the project's *own* skills as the review rubric — each changed file is routed
to the skills that govern its layer — then records a verdict that **blocks the push / PR when
any critical is found**.

It does not contain review rules of its own. It is an **orchestrator**: it reads the project's
instructions, classifies the diff, and runs the existing skills against the files they own.
Edit a routed skill and this review sharpens for free.

That only holds when the routed skills are **actually loaded**. A review written from this file
alone is your own opinion, not the project's rubric, however small the diff is. Invoke each
routed skill with the Skill tool, and list the ones you loaded in the report.

## When it runs

- **Manually** — `/pr-self-review` at any time to pre-flight the branch. This works in every
  gate mode.
- **Through the push gate** — the plugin registers `hooks/pr-gate.mjs` as a `PreToolUse` hook
  with matcher `Bash|PowerShell`. When `git push`, `gh pr create`, or `gh pr merge` is attempted
  and the current diff is un-reviewed, stale, or had a critical, the gate stops the command and
  tells Claude to run this skill first. A hook can't invoke a skill — it injects the
  instruction; you act on it, then retry the command.

The gate has three modes, read from the environment variable `PR_SELF_REVIEW_GATE`:

| Mode | What a gated command on an un-reviewed, stale, or blocked diff gets |
|---|---|
| `enforce` (default: variable unset or empty) | denied |
| `ask` | the user is asked to confirm, with the same reason text |
| `off` | nothing; no command is gated |

- An unrecognised value behaves as `enforce` and prints a warning. Only the explicit `off`
  turns the gate off. Opt out with `PR_SELF_REVIEW_GATE=off`; soften it with
  `PR_SELF_REVIEW_GATE=ask`.
- **Where to set it:** in the environment Claude Code is started with. A prefix on the command
  itself (`PR_SELF_REVIEW_GATE=off git push`) has no effect, because the hook is not a child of
  that command. The same holds for `PR_SELF_REVIEW_BASE`.
- A headless or automated session (`claude -p` in CI, a bot that pushes) has no one to run the
  review, so it must set `PR_SELF_REVIEW_GATE=off`.
- Only `git push`, `gh pr create`, and `gh pr merge` are gated in this version; a configurable
  list comes in a later release. A command matches only at a command position (the start of the
  command, or after `;`, `&&`, `|`, `(`, `then`, `do` and the like), and git's own options may
  come first (`git -C <dir> push`). `git push` inside an argument is not gated, and neither is a
  command handed to another shell as a string (`bash -c "git push"`) or run through a wrapper
  such as `sudo`.
- The verdict is stored at `<git-dir>/claude/pr-self-review-state.json` (`<git-dir>` as
  `git rev-parse --git-dir` gives it), so each worktree has its own and nothing is written in
  the working tree. A `.claude/.pr-self-review-state.json` left by an earlier version is no
  longer read and can be deleted.

## Review scope

The diff that would become / update the PR, plus everything still open locally.

**Base.** `PR_SELF_REVIEW_BASE` when it is set; otherwise the first of `main`, `origin/main`,
and the branch `origin/HEAD` points to that resolves to a commit. If nothing resolves, or the
variable names something that does not, stop and say so ("base not found", set
`PR_SELF_REVIEW_BASE`). Do not review an empty scope instead: the gate stops with the same
reason, and `record` writes nothing and exits non-zero.

With `<base>` resolved:

- committed branch changes: `git diff <base>...HEAD`
- working tree: `git diff HEAD` (staged + unstaged)
- untracked files: `git ls-files --others --exclude-standard`

Treat new files as fully in scope (read them whole), not just their diff hunks.

The gate identifies this scope by **content** (the merge-base plus the current content of every
changed or untracked path), not by diff text. Committing reviewed changes unchanged keeps the
review valid; any content change after the review makes it stale.

## Project instructions come first

The routed skills are defaults. The project's own instructions outrank them, so read those
before classifying anything (procedure step 1.5):

- the root `CLAUDE.md` / `AGENTS.md`, and every nested `CLAUDE.md` / `AGENTS.md` in a directory
  on the path from the root to a changed file;
- `.claude/rules/*.md`. A rule that declares path scoping (for example a `paths:` list in its
  frontmatter) applies only to changed files that match; a rule without scoping applies to all.

When two project instructions disagree, the one with the **most specific path** wins (a nested
`CLAUDE.md` over the root one). Note which instruction applies to which changed files, with its
file path: the merge step cites it.

This precedence covers **conventions only**: layout, naming, structure, style. It never removes
a leaked-secret finding or an endpoint that is missing authorization or open to injection / IDOR
(severity-rubric rows 1–2). See the merge rules in the procedure.

## File → skill routing

Classify **every changed file** by path; a file can land in several buckets (review it under
each). The globs are examples: match by role in the codebase. Full list + rationale in
**[references/skill-routing.md](references/skill-routing.md)**.

| Changed path | Bucket | Skills to run as the rubric |
|---|---|---|
| frontend components (e.g. `**/*.{ts,tsx}` in a web/client package) | UI | engineering-paved-path:frontend-ui-architecture, engineering-paved-path:react-best-practices, engineering-paved-path:next-best-practices, engineering-paved-path:typescript-expert |
| UI tests (e.g. `**/*.test.{ts,tsx}`, `e2e/**`) | UI tests | engineering-paved-path:react-testing-library *(+ UI above)* |
| backend HTTP routes / framework layer (e.g. `**/routes.ts`, a `platform/` or `http/` dir) | Backend HTTP | engineering-paved-path:fastify-best-practices, engineering-paved-path:onion-architecture |
| backend services & data access (e.g. `**/{service,repository}*.ts`, `**/repository/**`) | Backend app/data | engineering-paved-path:onion-architecture, engineering-paved-path:drizzle-orm-patterns |
| DB schema & migrations (e.g. `**/db/schema*/**`, `**/db/migrations/**`) | DB | engineering-paved-path:postgresql-table-design, engineering-paved-path:drizzle-orm-patterns |
| shared contracts / any `z.object` (e.g. a `contracts/` or shared package) | Contracts | engineering-paved-path:zod, engineering-paved-path:onion-architecture |
| pure domain/engine code (framework-free core) | Pure engine | engineering-paved-path:onion-architecture *(purity)*, engineering-paved-path:typescript-expert |
| **any** file touching auth / secrets / user input / uploads / an endpoint | Cross-cutting | engineering-paved-path:security |

`engineering-paved-path:engineering-insights` (and any non-review skill) is **intentionally
excluded** — it is not a review rubric.

## Severity & the critical gate

Only **critical** blocks; high / medium / low are reported but pass the gate. The full rubric
and the exact critical list are in **[references/severity-rubric.md](references/severity-rubric.md)**.
Critical = ships broken or unsafe behavior, e.g. a leaked secret, a missing-authz / injectable
endpoint, a data query missing the project's tenant key, a hand-edited or destructive
migration, a forked / out-of-sync shared contract copy, dropped boundary validation, or a
pure-domain module importing from an outer framework / infrastructure ring.

There is no per-finding waiver in this version. A critical the team judges acceptable still
gives the verdict `blocked`; the ways through are fixing it or running the gate in `ask`.

## Procedure

When invoked, copy this checklist and work through it:

```
- [ ] 1. Resolve the base and compute the review scope (above); list every changed file.
- [ ] 1.5. Load project instructions: the root and nested CLAUDE.md / AGENTS.md on the
         changed paths, and .claude/rules/*.md (honouring any path scoping a rule
         declares). Note which instruction applies to which files, with its file path.
         Most specific path wins.
- [ ] 2. Classify each file into buckets via references/skill-routing.md.
- [ ] 3. Load the rubric, then review. Every skill of every NON-EMPTY bucket is invoked with
         the Skill tool before its files are judged. There is no size exemption: a
         three-line diff that touches an endpoint still loads engineering-paved-path:security.
         - Several buckets → one subagent (Task) per bucket, in parallel. Each invokes its
           bucket's skills and reviews ONLY that bucket's files against them. Pass it the
           project instructions from step 1.5 that apply to those files.
         - One bucket, or a diff of a few files → no subagents. Invoke the skills yourself,
           in this thread, then review. Only the fan-out is skipped, never the skills.
         Findings: [{ file, line, severity, skill, title, why, fix }].
- [ ] 4. Merge findings; dedup the same issue reported by two skills; apply the project
         instructions (merge rules below), then the severity rubric. Count criticals.
- [ ] 5. Record the verdict so the gate can read it (run the helper bundled with this skill):
         node "${CLAUDE_PLUGIN_ROOT}/skills/pr-self-review/hooks/pr-gate.mjs" record --verdict <clean|blocked> --criticals <N>
         (clean iff N == 0). This stamps the current content of the scope — re-run after any fix.
- [ ] 6. Report (format below), leading with the gate result.
```

**Merge rules for step 4 (project instructions):**

- A routed skill's finding that **contradicts an applicable project instruction** is not a
  finding of any severity. Do not count it and do not list it under a severity heading. You may
  list it under the informational line "Project rule overrides skill default", naming the
  rule's file. Example: a skill expects a per-feature `index.ts`, and `.claude/rules/frontend.md`
  forbids barrel files.
- The instruction must actually apply: it covers the changed file (path scoping, nesting) and
  it speaks to the convention in question. A rule that is silent or only loosely related
  overrides nothing. Always name the file; an override without a cited file is not allowed.
- **Exempt: severity-rubric rows 1–2** (a leaked secret; an endpoint missing authorization or
  open to injection / IDOR). A project instruction that appears to permit one of these does not
  remove or downgrade the finding. It stays `critical`, it keeps blocking, and the finding names
  the conflicting project rule and its file so that a person decides.

Run step 5 as the **last** action, after any fixes, so the recorded hash matches the content the
user will push. Committing that content unchanged keeps the review valid. If the content changes
afterward, the gate marks the review stale and asks for a re-run. If `record` exits non-zero
(no base resolved, or not a git repository), nothing was recorded: report its message.

## Report format

```
PR Self-Review — <BLOCKED: N critical> | <PASS: 0 critical>
Scope: <X files> across buckets: <UI, Backend, …>
Project instructions read: <files, or "none found">
Skills loaded, one line per non-empty bucket:
- <bucket>: <its changed files> → <every skill invoked for them>

CRITICAL (blocks push)
- <file:line> [<skill>] <title> — <why>. Fix: <fix>.
  (rows 1–2 only, when a project rule conflicts) Conflicts with project rule: <rule file> — <what it says>. A person decides.

HIGH / MEDIUM / LOW
- <file:line> [<skill>] <title> — <why>.

Project rule overrides skill default (informational, not findings)
- <file> [<skill>] <skill default> — overridden by <rule file>.

Verdict recorded: <clean|blocked>. <Next step.>
```

If blocked, state plainly that while the gate mode is `enforce` (the default) `git push` /
`gh pr create` / `gh pr merge` will be denied until every critical is resolved and the review
re-run; in `ask` the user is asked to confirm instead. If clean, state that the gate will let
`git push` / `gh pr create` / `gh pr merge` through for this content, until it changes.

## Boundaries

- **Local gate only.** It gates local `git push` / `gh pr create` / `gh pr merge`; it cannot
  reach GitHub's web "Merge" button. The guarantee is *verify before the PR is opened/updated*.
- **A guardrail, not a lock.** A user can bypass the hook (mode `off`, or a wrapped command such
  as `bash -c "git push"`); treat a block as a strong signal to fix, not an unbreakable wall.
- **Work committed directly on the base branch is not gated.** The scope is what differs from
  the base. On `main` itself, with `main` as the base, a commit is already part of the base, so
  only uncommitted changes count and a push of committed work goes through un-reviewed. Work on
  a branch, or set `PR_SELF_REVIEW_BASE` to the remote branch (for example `origin/main`).
- **Quality of signal over volume.** Report the criticals and the few high-value findings; don't
  pad with style nits the routed skills wouldn't flag.
- **No rules of its own.** If a finding feels wrong, fix the routed skill, or write the project
  rule that overrides it — not this orchestrator.
