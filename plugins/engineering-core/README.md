# Engineering Core

The **stack-neutral base** for engineering work with Claude Code: a self-review gate before code
leaves the machine, a security review method, architecture principles, insights capture, and the
**roles contract** that lets a project choose which conventions apply to it.

It has no dependencies and names no framework. Everything about a particular stack lives in a
**convention pack** installed beside it.

> `sdd-engineering` 2.x and `architecture-review` 2.x build on `engineering-core` and load the
> stack skills by role from the packs you install. `engineering-paved-path` 3.0.0 is a deprecated
> bundle that installs core and the four packs; see its `MIGRATION-3.0.md`.

> **Do not enable it next to `engineering-paved-path` 2.x.** Both plugins ship `pr-self-review`,
> `security` and `engineering-insights`, so the skills are duplicated, and both register the
> `PreToolUse` push gate and the `Stop` insights hook, so a push is checked twice and the
> insights reminder appears twice. Disable or uninstall `engineering-paved-path` first. Nothing
> enforces this.

## Skills

| Skill | What it gives Claude |
|-------|----------------------|
| `pr-self-review` | A local review of the diff before a push or a pull request, with a severity rubric and a gate that blocks on any critical finding |
| `security` | The security review method: confidence-based review, OWASP Top 10:2025, data-flow tracing, checklists |
| `architecture-principles` | Dependencies point inward, ports and adapters, one composition root, validation at boundaries |
| `engineering-insights` | Capture of durable learnings at the end of a session, reminded by a `Stop` hook |
| `setup` | Builds and checks the project's `.claude/engineering.json`, finds technologies no skill covers, and researches practices (modes below) |
| `roles` | Reference only: the role vocabulary, the pack registry format and how the layers merge |

## Roles and packs

Workflows built on this plugin never name a stack's skills. They name **roles**:

`language`, `validation`, `frontend-architecture`, `frontend-framework`, `ui-testing`,
`backend-architecture`, `backend-framework`, `data-access`, `schema-design`, `security-examples`.

A convention pack fills roles with its skills and adds review routing rows and critical rules,
through a registry file it ships (`skills/conventions/conventions.json`). The packs in this
marketplace:

| Pack | Fills |
|------|-------|
| `typescript-pack` | `language` |
| `zod-pack` | `validation` |
| `react-next-pack` | `frontend-architecture`, `frontend-framework`, `ui-testing`, `security-examples` |
| `node-backend-pack` | `backend-architecture`, `backend-framework`, `data-access`, `schema-design`, `security-examples` |

Install any subset. A role nobody fills is not an error: the work goes on and the output says
"no skill for role `<role>`". With no pack at all, `pr-self-review` reviews every file against
`security`.

A project steers this in `.claude/engineering.json`:

```json
{
  "version": 1,
  "packs": ["typescript-pack", "react-next-pack", "acme-conventions"],
  "roles": { "frontend-architecture": ["acme-conventions:ui-structure"] }
}
```

- `packs`: the active packs, in order. Unset, every installed pack is active.
- `roles`: the project's own filler for a role, replacing the packs'. `[]` says the role does
  not apply to this repository, and it is then not reported as unfilled.
- `review.critical`: the project's own critical rules, or `{ "disable": "<id>" }` to remove a
  pack's. The two core rules (`core.leaked-secret`, `core.missing-authz`) cannot be disabled.

Every key, its default and its environment override are in
[`docs/ENGINEERING-CONFIG.md`](../../docs/ENGINEERING-CONFIG.md). To see what is in effect:

```bash
node <plugin root>/scripts/resolve-conventions.mjs --pack <name>=<path to its conventions.json> ...
```

It prints each role's skills and the layer they came from, the merged routing rows and critical
rules, and diagnostics (a listed pack that is not installed, two packs filling one role, an
unknown role, a malformed registry). The `roles` skill has the full contract, including how to
write a pack of your own. Organisation- or project-specific conventions belong in your own
plugin, published from your own marketplace and listed in `packs`.

## Setup

`engineering-core:setup` has three modes. With no mode it runs `init` when `.claude/engineering.json`
is absent, and `doctor` otherwise.

- `init` proposes the config from the repository's facts, one section at a time (`packs`/`roles`,
  `review`, `sdd`, `insights`), each as a diff you confirm or decline. Hand-set keys are kept.
- `doctor` compares the config with the repository: missing packs or skills, technologies no active
  skill covers, recommended packs that are not installed, and packs whose `targets` majors no longer
  match the lockfile. Gaps you accept (with a reason) are listed, not repeated.
- `research` looks for practices and skills for one gap: it adopts a third-party skill or drafts one,
  and can propose a candidate critical rule.

Trust rules:

- It never installs a plugin and never runs a command it proposes. Every change is confirmed per
  item.
- An adopted skill is fetched at a pinned commit SHA with a `provenance.json` record, and staged in
  `.claude/engineering/staged-skills/`, which Claude Code loads nothing from. Approving it moves it
  to `.claude/skills/`; attaching it to the review is a separate step, through `review.extraSkills` or a `review.routing` row, never `roles`.
- Third-party content is untrusted data: it is shown, scanned and flagged, never followed.
- Web queries carry technology names only, never project, file or company identifiers.

Core ships what it uses: `scripts/repo-facts.mjs` (the facts), `scripts/gap-report.mjs` (gaps,
pack recommendations, `targets` drift), `scripts/vendor-skill.mjs` (pinned fetch, stage, promote),
`data/known-technologies.json` (the technology catalogue, changed by a core release) and
`data/known-packs.json` (generated from the marketplace by `npm run gen:known-packs`). A pack
declares `detect`, `covers` and `targets` in its registry; see the `roles` skill.

`pr-self-review` reports a candidate critical rule (one proposed by `research` and not yet promoted)
as `major`, not `critical`, so it cannot block a push until you promote it.

## Hooks

- **Push gate** (`PreToolUse`, matcher `Bash|PowerShell`): stops `git push`, `gh pr create` and
  `gh pr merge` (or the project's `review.gatedCommands`) when the diff is un-reviewed, stale or
  blocked. Modes `enforce` (default), `ask`, `off`: see
  [`skills/pr-self-review/README.md`](skills/pr-self-review/README.md).
- **Insights reminder** (`Stop`): reminds Claude once per session to capture learnings when files
  changed. Turn it off with `insights.nudge: false`.

Both read only `.claude/engineering.json` and the environment, never another plugin's files.

## Install

```bash
claude plugin marketplace add RostK/my-monkeys
claude plugin install engineering-core@my-monkeys
claude plugin install typescript-pack@my-monkeys   # and any other pack you want
```

## Versioning

See [CHANGELOG.md](CHANGELOG.md). Released as an immutable semver; packs pin it with `^1.0.0`.
