# Project config: `.claude/engineering.json`

This is the normative reference for the project config file read by the `sdd-engineering`
and `engineering-core` plugins (SPEC-04; `packs`, `roles` and
`review.critical` are SPEC-05's). A team commits one file, and every teammate's session
uses it. One machine can override any key through an environment variable without editing the file.

With no file and no environment variables, every plugin behaves as it did before the file existed:
specs go to `specs/`, plans to `plans/`, the push gate gates `git push`, `gh pr create` and
`gh pr merge`, and the insights nudge names `LEARNINGS.md`.

## Where the file is read from

There is one file per repository, at the repository root:

1. Start at the session directory: `$CLAUDE_PROJECT_DIR`, or the current directory when it is unset.
2. Walk up to the nearest directory that has a `.git` entry (a directory, or the `.git` file of a
   worktree or submodule). That is the repository root. No `git` process is started.
3. Read `<repository root>/.claude/engineering.json`, and only that file. When no directory above
   has a `.git` entry, the session directory takes the root's place.

The directory the file is read from is the **project root**: every relative path in the file is
resolved against it. With no file, the project root is the session directory.

The reader also reports `repoRoot`: the directory of step 2 (or the session directory when there
is no `.git` above it), which does not depend on whether the file exists. A tool that creates the
file, such as `engineering-core:setup`, writes it there.

A `.claude/engineering.json` inside a subpackage (a session started in `packages/web`) is **not**
read. Hooks print one line on stderr naming it, skills report it, and the reader's CLI lists it under
`ignoredFiles`. Per-package differences belong in `review.routing` and `review.waivers` rows (which
match paths) or in that package's `CLAUDE.md` and `.claude/rules/`.

## Precedence

For each key: **environment variable** (set and non-empty) **> file** (present and valid)
**> built-in default**.

List-valued environment variables (`SDD_WORKTREE_SETUP`, `PR_GATE_COMMANDS`) take a JSON array of
strings, such as `["pnpm install","pnpm codegen"]`. A value that is not a JSON array is one entry:
`pnpm i && pnpm codegen` is a single command. Boolean variables take `0`, `false`, `no` or `off`
for false and `1`, `true`, `yes` or `on` for true.

An environment variable reaches hooks only when it is in the environment Claude Code was started
with, or in the `env` block of a settings file. A prefix on a shell command (`X=1 git push`) does
not reach the hook that judges that command.

## Keys

`version` is required and must be `1`. Every other key is optional.

<!-- keys:start -->
| Key | Type | Default | Env override | Meaning |
| --- | --- | --- | --- | --- |
| `sdd.specDir` | path | `specs` | `SDD_SPEC_DIR` | Where `spec-creator` writes specs and the spec `INDEX.md`. |
| `sdd.specFileName` | file-name pattern | `SPEC-{id}-{date}-{slug}.md` | none | The file name of a new spec; see "Spec naming, index and approval". |
| `sdd.specIndex` | boolean | `true` | none | Whether `spec-creator` keeps `INDEX.md` in the spec directory. |
| `sdd.designReview` | `"off"` or `"required"` | `off` | none | Whether `run-plan` builds a plan only after a design review; see "Design review". |
| `sdd.specApproval` | `"auto"` or `"user"` | `auto` | none | Who approves a spec: `auto` when no open question is left, `user` only on your word. |
| `sdd.planDir` | path | `plans` | `SDD_PLAN_DIR` | Where `implementation-planner` writes plans. |
| `sdd.retroDir` | path | `retros` | `SDD_RETRO_DIR` | Where `retro` writes its reports and `trends.md`. |
| `sdd.telemetryLedger` | path | unset: `<retroDir>/ledger.jsonl`, only when `<retroDir>` exists | `SDD_TELEMETRY_LEDGER` | Telemetry ledger. With the key unset and no `<retroDir>`, nothing is captured. |
| `sdd.worktrees.mode` | `"isolated"` or `"sequential"` | `isolated` | `SDD_WORKTREE_MODE` | `isolated`: each implementer in its own git worktree. `sequential`: one implementer at a time in the main working tree, one commit per unit. |
| `sdd.worktrees.setup` | string[] | `[]` | `SDD_WORKTREE_SETUP` | Shell commands run before an implementer works: in each worktree after the sync (isolated), or once before the first unit (sequential). A failing command stops the unit. |
| `review.gate` | `"off"`, `"ask"` or `"enforce"` | `enforce` | `PR_SELF_REVIEW_GATE` | Gate mode: `enforce` denies an un-reviewed, stale or blocked gated command, `ask` asks you, `off` allows everything. |
| `review.baseBranch` | string | unset: `main`, then `origin/main`, then the remote's default branch | `PR_SELF_REVIEW_BASE` | The branch the work merges into. A set value that does not resolve is reported, not ignored. |
| `review.gatedCommands` | string[] | `["git push", "gh pr create", "gh pr merge"]` | `PR_GATE_COMMANDS` | Commands that need a fresh clean review. Setting it **replaces** the default list. `[]` turns gating off. |
| `review.extraSkills` | string[] (skill ids) | `[]` | none | Review skills added to every review bucket. |
| `review.routing` | rows `{ match, skills, mode? }` | `[]` | none | Project routing rows; see below. |
| `review.waivers` | rows `{ rule, match, reason }` | `[]` | none | Accepted exceptions to a critical rule; see below. |
| `insights.nudge` | boolean | `true` | `INSIGHTS_NUDGE` | Whether the Stop hook reminds Claude to capture insights. |
| `insights.target` | `"learnings"`, `"file"`, `"rules"` or `"adr"` | `learnings` | `INSIGHTS_TARGET` | Where `engineering-insights` writes; see below. |
| `insights.path` | path | per target | `INSIGHTS_FILE` (target `learnings` only) | The file or directory for the target. |
| `packs` | string[] (plugin names) | unset: every installed pack, in alphabetical order | none | The active convention packs, in the order their registries apply; see "Packs and roles". `[]` means no pack. |
| `roles` | object: role → string[] (skill ids) | `{}` | none | Role fillers set by the project. A role listed here replaces that role's whole list; `[]` marks the role as not applicable. |
| `agents` | object: agent name → `{ model }` | `{}` | none | The model an agent is launched on; see "Agent models". |
| `review.critical` | rows `{ id, rule, roles? }` or `{ disable }` | `[]` | none | Project critical rules, added to those of core and the packs; `disable` removes a pack's rule. |
<!-- keys:end -->

Paths are relative to the project root, or absolute. A `specDir` or `planDir` outside the project
root works, but Claude Code only writes there when the directory is listed in the
`permissions.additionalDirectories` setting; `write-spec` and `plan-implementation` warn about that
before writing.

### Spec naming, index and approval

Three keys fit `write-spec` and `spec-creator` to a repository that already has its own way of
keeping specs. With none of them set, nothing changes.

- **`sdd.specFileName`** is the file name of a new spec, as a pattern. `{id}` is the spec's
  number (two digits or more, the next free one) and must appear exactly once; `{date}` is
  today's date as `YYYY-MM-DD`; `{slug}` is the feature's slug. It is a file name, not a path:
  the directory is `sdd.specDir`. `"T{id}-{slug}.md"` gives `T07-offline-cache.md`. The spec's
  id is the text before `{id}` plus the number (`SPEC-07`, `T07`); when a placeholder stands
  before `{id}`, the id is `SPEC-` plus the number. Existing specs are not renamed.
- **`sdd.specIndex: false`** means there is no `INDEX.md`: `spec-creator` neither reads nor
  writes one, and takes the next number from the file names in the spec directory that fit the
  pattern.
- **`sdd.specApproval: "user"`** keeps a spec at `draft` until you say it is approved.
  `write-spec` then ends by asking, and passes your approval to `spec-creator`; a headless
  `spec-creator` call never writes `approved`. With `"auto"` (the default) a spec becomes
  `approved` once no `[NEEDS CLARIFICATION]` marker is left and the brief asks for it.

The spec template stays optional: `spec-creator` uses the project's template when it has one.

### Design review

Some repositories require a design review between the plan and the build. With
`sdd.designReview: "required"`:

- `plan-implementation` ends by saying that the plan needs a design review before it can be
  built, and names the line `run-plan` will look for.
- `run-plan` starts BUILD only when the plan file carries a line of the form
  `Design review: approved by <who>, <YYYY-MM-DD>`. Without it, it stops at intake and asks. It
  writes that line only on your explicit word that the review happened, with the name you give.
- The plugin does not run the review. Who reviews the plan, and how (a person, an adversarial
  agent on a stronger model, a meeting), is the repository's own business; the flow keeps the slot.

With `"off"` (the default) nothing changes.

### Agent models

Each agent's definition names a model (`plan-verifier` and `architecture-reviewer` run on
Sonnet, for example). `agents` changes it for one project without editing a plugin:

```json
{ "version": 1, "agents": { "plan-verifier": { "model": "opus" } } }
```

The key is the agent's name: `spec-creator`, `implementation-planner`, `implementer`,
`plan-verifier`, `architecture-reviewer` or `researcher`. `model` is an alias the Agent tool
accepts, such as `opus`, `sonnet` or `haiku`. The skill that launches the agent (`write-spec`,
`plan-implementation`, `run-plan`) reads the key and passes the model on that launch, and names
it in its report. An agent that is not listed runs on its definition's model. The setting does
not reach an agent you launch yourself, outside those skills.

### Gated commands

Each entry is split on whitespace into tokens. A shell command (from the Bash or the PowerShell tool)
matches when those tokens appear in sequence, separated by whitespace and ending on a word boundary,
**at a command position**: the start of the command, or after `;`, `&`, `&&`, `|`, `||`, `(`, `$(`,
a backtick or a newline, optionally after `NAME=value` assignments and the shell words `then`, `do`,
`else`, `time`, `!` and `{`. For an entry that starts with `git`, git's own options may stand before
the subcommand (`git -C app push`).

So `["git push", "glab mr create"]` gates `glab mr create --fill`, `git push -u origin x` and
`cd app && glab mr create`, and does not gate `gh pr create`, `git pushx`, `echo glab mr create` or
`git commit -m "glab mr create later"`. A command handed to another shell as a string
(`bash -c "glab mr create"`) is not gated: the gate is a local guardrail, not a lock.

### Review routing

`pr-self-review` sorts every changed file into review buckets by the routing table in
`pr-self-review/references/skill-routing.md`. The project adds to it:

- `review.extraSkills`: these skills are added to every bucket.
- `review.routing`: for each row whose `match` glob (or one of its globs, matched against the
  repository-relative path) matches a changed file:
  - `mode: "add"` (the default) adds the row's skills to that file's buckets. For a file that
    no pack row matches, the row adds to the fallback: the file is still reviewed against the
    `language` role's skills and `engineering-core:security`, and against the row's skills too;
  - `mode: "replace"` reviews the file with only the row's skills plus `extraSkills`, and is
    the one way to take the fallback away. A `replace` row
    with `skills: []` skips the file; the report lists it as "skipped by project routing".
- A pack's row does not reach into a dot-directory (`.claude/`, `.github/`, `.storybook/`)
  unless its glob names that directory: `**/hooks/**` matches `src/hooks/useCart.ts` and not
  `.claude/hooks/scope-gate.mjs`. A project row matches as written, so a row of your own is how
  you route such files.
- A skill that is not installed in the session is reported as "unavailable project review skill".
  The review continues.
- `.claude/engineering.json` itself is always reviewed. A change that weakens the gate (lowers
  `review.gate`, leaves a command ungated that was gated before (also by setting
  `review.gatedCommands` for the first time to a list without one of the defaults), adds a
  `replace` row, or adds a waiver) is a
  `major` finding: shown prominently, never blocking.

### Waivers

Every critical rule in `pr-self-review/references/severity-rubric.md` has a stable id, such as
`core.missing-authz` or `zod.unvalidated-boundary`. A waiver accepts one exception:

```json
{ "rule": "core.missing-authz", "match": "apps/web/app/api/health/**", "reason": "public liveness probe, returns no data" }
```

A critical finding whose rule id and file match an entry is listed under "Waived criticals" with the
reason and does not block. The same finding in a file the entry does not match still blocks. An entry
with an unknown rule id or an empty `reason` is reported and ignored. `pr-self-review` never adds a
waiver on its own; it writes one only when you ask for that specific exception, and adding one is a
`major` finding in the next review.

### Insights targets

| `insights.target` | `insights.path` default | What `engineering-insights` does |
| --- | --- | --- |
| `learnings` | `LEARNINGS.md` | Writes the per-module file of that name in each touched module (the behaviour before this file existed). `INSIGHTS_FILE` overrides the name. |
| `file` | none (required) | Writes every insight to that one project file. |
| `rules` | `.claude/rules` | Appends to the existing topic file that best fits; creates `<topic>.md` only when none fits; never reorders or rewrites existing rules. |
| `adr` | `docs/adr` | Writes only decision-type insights (a choice between alternatives, with its reason), one new numbered record each, following the folder's numbering and template, or else Context / Decision / Consequences. Other insights are reported in the session summary, not written. Existing records are never edited. |

For every target, the file is re-read before writing and nothing is duplicated.

## When the file is invalid

| Problem | Hooks (`pr-gate`, `insights-capture`, `capture-telemetry`) | Skills and agents |
| --- | --- | --- |
| No file | Env and defaults, no message. | Same. |
| Not valid JSON, not an object, or `version` missing or not `1` | The whole file is ignored: env and defaults. One stderr line names the file. Exit 0. | Report the problem, naming the file, and ask before writing a spec, plan or insight. |
| A known key has the wrong type, or a row is incomplete | That key (or row) falls back to env and its default; the rest of the file still applies. One stderr line names the file and the key. | Report the key and ask before writing to a location it affects. |
| An env variable has a value its key does not accept | That key uses its built-in default. A bad `PR_SELF_REVIEW_GATE` therefore means `enforce`. | Same, reported. |
| Unknown key | Ignored. | Ignored (listed in the CLI's diagnostics as `info`). |
| `.claude/engineering.json` in a subpackage | Not read; one stderr line names it. | Reported. |

An invalid file never makes a hook block, and never turns off a gate that the environment or the
defaults turn on.

## Checking what is in effect

```bash
node <plugin root>/scripts/engineering-config.mjs resolve [--project <dir>]
```

`<plugin root>` is the installed `sdd-engineering` or `engineering-core`
plugin (`engineering-paved-path` 2.x also carried a copy; 3.0.0 ships none). The command
prints every key's effective value, its source (`env`, `file` or `default`), the file it read, the
`projectRoot` and the `repoRoot`, any
file it ignored, the reader's `readerVersion`, and `diagnostics` (each with a `level` of `error`,
`warning` or `info`). Its exit code is always 0. Skills run the same command through
`${CLAUDE_PLUGIN_ROOT}` and pass the resolved absolute paths to their agents.

## Stability

Within `version: 1`, a key is never renamed and its type, meaning, default and env override never
change; keys are only added. Every plugin ships its own byte-identical copy of the reader, and each
copy carries a `readerVersion` that rises when keys are added. Two installed plugins of different
ages therefore resolve the same value for every key both know.

Editors can validate the file with `schemas/engineering-config.schema.json` (draft-07) by adding
`"$schema": "https://raw.githubusercontent.com/RostK/my-monkeys/main/schemas/engineering-config.schema.json"`.
Readers ignore `$schema`. The schema is strict inside `sdd`, `review` and `insights` and allows
unknown top-level keys; the readers are lenient everywhere.

## Trust

`.claude/engineering.json` is repository content, and a pull request can change it. It is trusted as
much as the repository's own scripts, and no more:

- `sdd.worktrees.setup` runs shell commands on a teammate's machine during `run-plan`. `run-plan`
  shows them in its INTAKE report before they run.
- `review.*` can weaken the local push gate. Such a change is a `major` finding in self-review. It
  cannot be prevented: the gate is a local guardrail, not a server-side rule.

Environment values are trusted as the local user's own choice. `match` globs and skill ids are data
and never run.

## Generate it with `engineering-core:setup`

You do not have to write the file by hand. `engineering-core:setup init` reads the repository
(dependency manifests and lockfile, config files, the git remote's host kind, instruction and
learnings files, spec and plan directories) and proposes values for `packs` and `roles`, `review`,
`sdd` and `insights`. Each section is shown as a diff against the current file and applied only
when you confirm it; a declined section is left as it was, and keys you set yourself are kept.
It never installs a plugin, and it never runs a command it proposes (for example the
`sdd.worktrees.setup` commands): they are written to the file as text, and the trust rules above
apply when they later run.

`engineering-core:setup doctor` compares the file with the repository and the active packs: a pack
that is listed but not installed, a skill a role names that is missing, a technology no active skill
covers, and a pack whose `targets` no longer admit the major version in the lockfile. It changes
nothing without confirmation.

The skill keeps two things beside the config. They are not config keys, the readers do not read
them, and they are not in the table above:

- `.claude/engineering/accepted-gaps.json`: gaps you chose to accept, each with an id, a reason and
  a date. `doctor` lists them instead of reporting them again.
- `.claude/engineering/staged-skills/`: third-party skills fetched by `research` mode, held here
  with a `provenance.json` until you approve them. Claude Code loads no skill from this directory.

## Example: a pnpm monorepo on GitLab

```json
{
  "$schema": "https://raw.githubusercontent.com/RostK/my-monkeys/main/schemas/engineering-config.schema.json",
  "version": 1,
  "sdd": {
    "specDir": "docs/sdd/specs",
    "planDir": "docs/sdd/plans",
    "retroDir": "docs/sdd/retros",
    "worktrees": {
      "mode": "isolated",
      "setup": ["pnpm install --frozen-lockfile", "pnpm codegen"]
    }
  },
  "review": {
    "baseBranch": "main",
    "gatedCommands": ["git push", "glab mr create", "glab mr merge"],
    "extraSkills": ["house-rules"],
    "routing": [
      { "match": "apps/web/**", "skills": ["web-conventions"] },
      { "match": "**/__generated__/**", "skills": [], "mode": "replace" }
    ]
  },
  "insights": {
    "target": "rules",
    "path": ".claude/rules"
  }
}
```

On a low-memory laptop, one developer can run the units one after another without touching the file:
set `SDD_WORKTREE_MODE=sequential` in the environment Claude Code starts with.

## Packs and roles (SPEC-05)

`engineering-core` and the stack packs (`typescript-pack`, `zod-pack`, `react-next-pack`,
`node-backend-pack`, and any private pack of your own) describe conventions as **roles**: named
slots such as `language` or `frontend-architecture` that a skill fills. Each pack ships a registry
file saying which roles its skills fill, which files its skills review, and which findings are
critical. The role names and the registry format are defined by the `engineering-core:roles` skill.

Three keys let a project steer that. Since reader version 2 the readers check their shape and print
them; the merge with the packs' registries is done by `engineering-core`'s
`scripts/resolve-conventions.mjs`, in this order, each layer replacing the one before:
core defaults, then each active pack in `packs` order, then this file.

```json
{
  "version": 1,
  "packs": ["typescript-pack", "react-next-pack", "acme-conventions"],
  "roles": { "frontend-architecture": ["acme-conventions:ui-structure"] },
  "review": {
    "critical": [
      { "id": "acme.unaudited-export", "rule": "A data export endpoint that writes no audit entry", "roles": ["backend-framework"] },
      { "disable": "node-backend.destructive-migration" }
    ]
  }
}
```

- **`packs`** lists the active packs by plugin name. Unset, every installed plugin that has a
  `<name>:conventions` skill is active, in alphabetical order, and the orchestrating skill names
  the packs it found. Listing them is the reliable form, and the order matters when two packs fill
  the same role: the later one wins (except `security-examples`, which adds up across packs). A listed pack that is not installed is reported and skipped.
- **`roles`** maps a role to an ordered list of skill ids (the first is primary). A role listed
  here replaces that role's whole list from core and the packs. `[]` says the role **does not
  apply** to this repository (`"backend-architecture": []` in a repository with no server): no
  skill fills it, and agents do not report "no skill for role" for it. A role that is merely
  absent, with no pack filling it, is unfilled and is still reported. An unknown role name is
  reported and ignored.
- **`review.critical`** rows are appended to the critical rules of core and the active packs. A
  row `{ "disable": "<id>" }` removes a pack's rule. A `core.*` rule cannot be disabled: such a
  row is reported and ignored. For an exception to any rule in particular files, use
  `review.waivers`.

`review.routing` rows keep the meaning above: pack rows are applied first, and a project row with
`mode: "replace"` overrides every pack row for the files it matches.

`sdd-engineering` 2.x and `architecture-review` 2.x act on them through `engineering-core`: the
orchestrating skills resolve once and pass the role map to every agent. The older
`engineering-paved-path` 2.x and `sdd-engineering` 1.x print these keys but do not act on them.
