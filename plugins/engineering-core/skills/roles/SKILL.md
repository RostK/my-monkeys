---
name: roles
description: "Reference contract of engineering-core, not a work skill: the role vocabulary (language, validation, frontend-architecture, backend-architecture and the others), the format of a convention pack's registry file, and how core defaults, pack registries and the project's .claude/engineering.json are merged into the effective roles, review routing and critical rules. Read it when a skill or agent needs to know which skill fills a role, when resolving conventions at the start of a run or a review, or when writing a convention pack. Do not select it for implementation or review work: it holds no coding or review rules."
---

# Roles and the conventions registry

Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on conflict; this skill fills gaps.

`engineering-core` and the workflows built on it never name a stack's skills. They name
**roles**: slots such as `language` or `backend-architecture`. Which skill fills a role is
decided by the convention packs that are installed and by the project's own config. This skill
is the contract for that: the role names, the registry a pack ships, the merge, and the
procedure an orchestrating skill follows.

It is a reference, not a rubric. It never appears in a "skills applied" list.

## The roles

| Role | Purpose | Read by |
|---|---|---|
| `language` | language/type-system rules | implementer, planner, plan-verifier, arch-reviewer, pr-self-review |
| `validation` | schema/contract validation at boundaries | implementer, planner, arch-reviewer, pr-self-review |
| `frontend-architecture` | where UI code lives, module boundaries | planner, implementer, plan-verifier, arch-reviewer, pr-self-review |
| `frontend-framework` | UI library + meta-framework mechanics | implementer, pr-self-review |
| `ui-testing` | component/interaction test style | implementer, pr-self-review |
| `backend-architecture` | layering/ring placement for server code | planner, implementer, plan-verifier, arch-reviewer, pr-self-review |
| `backend-framework` | HTTP framework mechanics | implementer, pr-self-review |
| `data-access` | ORM/query/transaction patterns | implementer, pr-self-review |
| `schema-design` | DB schema, migrations | implementer, pr-self-review |
| `security-examples` | stack-specific vulnerable/safe pairs | implementer, arch-reviewer, pr-self-review |

- A role maps to **zero or more** skill ids. Order is significant: the first entry is primary.
- The vocabulary is closed. A role name outside this table is reported as unknown and ignored.
  Adding a role is a minor release of `engineering-core`.
- Core fills no role by default. The stack-neutral skills are core's own and are named
  directly, not through a role: `engineering-core:architecture-principles`,
  `engineering-core:security`, `engineering-core:pr-self-review`,
  `engineering-core:engineering-insights`.

## When a role has no skill

A role that resolves to no skill is normal. There are two cases, and the resolver tells them
apart:

- **Unfilled** (`unfilledRoles`): no active pack fills the role and the project says nothing
  about it. Continue without one, and say **"no skill for role `<role>`"** in your output.
- **Not applicable** (`notApplicableRoles`; `notApplicable: true` in `roles`): the project set
  the role to `[]` in `.claude/engineering.json`, which says the concern does not exist in this
  repository (`"backend-architecture": []` where there is no server). Continue without one and
  **say nothing**: no "no skill for role" line, in a brief, a summary or a report.
- In review, a file that no routing row matches is reviewed against the `language` role's
  skills (if it is filled) plus `engineering-core:security`. A project `review.routing` row
  with `mode: "add"` adds its skills to that fallback; a pack row that matches the file, or a
  project row with `mode: "replace"`, takes its place.
- Never fail, never block, and **never invent a skill id** to fill the gap.

## The registry a pack ships

A convention pack is a plugin that carries skills for one stack plus a registry that says how
they fit the roles. The registry is a JSON file:

```
plugins/<pack>/skills/conventions/conventions.json
```

```json
{
  "format": 1,
  "roles": {
    "frontend-architecture": ["acme-conventions:ui-structure"]
  },
  "routing": [
    {
      "match": ["**/*.tsx", "**/components/**"],
      "roles": ["frontend-architecture"],
      "bucket": "UI",
      "why": "file placement and feature boundaries"
    }
  ],
  "critical": [
    {
      "id": "acme.cross-feature-import",
      "roles": ["frontend-architecture"],
      "rule": "A feature imports another feature's internals"
    }
  ]
}
```

| Key | Meaning |
|---|---|
| `format` | Must be `1`. |
| `roles` | Role name → ordered skill ids that fill it. |
| `routing` | Review rows. A changed file matching `match` (a glob or a list of globs on repository-relative paths) is reviewed against `skills` (the pack's own skill ids) and against whatever fills the roles listed in `roles`. A row needs at least one of the two. A pack row does not match a path under a dot-directory (`.claude/hooks/`, `.github/`) unless its glob names that directory (`.storybook/**`); a project `review.routing` row matches as written. `roles` is how a row reaches a neighbouring concern: a UI row adds `"roles": ["language"]` instead of naming another pack's skill, and the resolver turns it into the effective fillers. A row also lists the pack's **own** skill under `roles`, not `skills`, whenever that skill fills one of the pack's roles: then a project or a later pack that fills the role replaces it in routing too. `skills` is only for skills that fill no role. `bucket` names the kind of file; `why` says what the skills look for there. Both are optional and are read by the reviewer. |
| `critical` | Findings that block the review gate. `id` is `<owner>.<kebab-name>` and is never renamed, because project waivers name it. `rule` is one sentence. `roles` lists the roles whose skills judge it. The owner `core` is reserved. |
| `detect` | Optional. When `engineering-core:setup` should **recommend** the pack: `{ "dependencies"?: [...], "files"?: [...] }`. It matches when **any** listed package is declared in a project manifest (never a lockfile-only, transitive one) or **any** listed glob matches; a directory ends with `/` (`.storybook/`). Globs are relative to a manifest directory or the project root. |
| `covers` | Optional. Which technologies the pack's skills **teach**, for the gap report. Each entry is a technology id from core's catalogue (`data/known-technologies.json` in this plugin), or, for a technology the catalogue lacks, an inline entry of the catalogue's shape: `{ "id", "name", "category"?, "dependencies", "files" }` (at least one of the two lists non-empty). An inline entry joins the catalogue for that run while the pack is active. An id found in neither place is reported and ignored. A pack with no `covers` covers nothing the report can see, and the report names it. |
| `targets` | Optional. Dependency name → the **major** versions the pack's skills were written for: `{ "zod": [4] }`. Integers, not ranges. `engineering-core:setup` in `doctor` mode reports a project whose lockfile resolves a major outside the list; a dependency with no resolved version is not checked. Declare it for every technology whose guidance is version-specific. |

The format is fixed by `schemas/engineering-conventions.schema.json` in the marketplace
repository. `acme-conventions` above is a placeholder for a pack's own plugin name.

`detect`, `covers` and `targets` are read by `engineering-core:setup` (through
`scripts/gap-report.mjs`), not by the resolver: the merge below ignores them, so a registry
that omits them resolves exactly as before. `detect` and `covers` are separate on purpose: a
pack is usually recommended by one or two dependencies and covers more than those. Example:

```json
{
  "format": 1,
  "roles": { "validation": ["acme-conventions:schemas"] },
  "detect": { "dependencies": ["acme-schema"] },
  "covers": [
    "zod",
    { "id": "acme-schema", "name": "Acme schema", "dependencies": ["acme-schema"], "files": ["acme.config.*"] }
  ],
  "targets": { "zod": [4], "acme-schema": [2] }
}
```

Beside the file, the pack ships a skill named **`conventions`** (id `<pack>:conventions`). It
is a registry pointer, not a work skill. Its body states the file's absolute path in one line
that starts with `Registry file:`, followed by Claude Code's skill-directory variable (the name
`CLAUDE_SKILL_DIR` written as a dollar sign and braces) and `/conventions.json`. Claude Code
replaces that variable with the skill's directory when it loads the skill, so the loaded skill
shows the real path, for example:

```
Registry file: /home/me/.claude/plugins/acme-conventions/skills/conventions/conventions.json
```

That line is how a pack tells the resolver where its registry is. (The variable is spelled out
in words here because it would otherwise be replaced with this skill's own directory.) A `conventions` skill is never selected for implementation or review
work and never appears in a "skills applied" list. The one reason to load it is step 2 of
"Resolving" below: to read that path.

## How the layers merge

The effective configuration is built from three layers, each replacing the same key of the one
before:

1. **Core defaults**: every role empty; no routing rows; the two critical rules
   `core.leaked-secret` and `core.missing-authz`.
2. **Each active pack's registry**, in `packs` order.
3. **The project file** `.claude/engineering.json`: `roles`, `review.critical`,
   `review.routing`.

| Key | Rule |
|---|---|
| `roles` | A later layer replaces the **whole list** for a role it names. Roles it does not name keep their value. Exception: `security-examples` **adds up** across packs (fillers concatenated in `packs` order, without duplicates, and no conflict reported), since a full-stack repository needs both stacks' examples; a project list still replaces it. |
| `routing` | Pack rows are always **appended**. Project rows come last and keep their `mode`: `add` (default) adds skills to the files it matches; `replace` overrides every pack row for those files, and `replace` with `skills: []` skips them. |
| `critical` | Later rows are **appended**. A project row `{ "disable": "<id>" }` removes an earlier rule, except a `core.*` rule: that row is reported and ignored. An exception for particular files, core rules included, is a `review.waivers` entry. |

**Which packs are active.**

- `packs` set in the project file: exactly the listed plugins, in that order.
- `packs` not set: every installed plugin that has a `<name>:conventions` skill in this
  session's skill list, in alphabetical order. This depends on the list being complete, so
  **name the packs you found** in your output. Listing them in `packs` is the reliable form.
- `packs: []`: no pack. Everything runs on core alone.

**Diagnostics the resolver reports** (each as a line in `diagnostics`, never as a failure):

| Situation | What is reported | What happens |
|---|---|---|
| `packs` names a plugin whose `conventions` skill is not available | "pack `<name>` listed but not installed" | that layer is skipped |
| A registry path that does not exist or cannot be read | the pack and the path | that layer is skipped |
| A registry file that is not valid JSON or breaks the format | the pack and the error | that layer is skipped whole |
| Two packs fill the same role (not `security-examples`) | the role and both packs | the later pack wins; with `packs` unset the order is alphabetical, so set `packs` to choose |
| A role name outside the table above | "unknown role `<x>` from `<pack>`" | the entry is ignored |
| A project `disable` of a `core.*` rule | the rule id | the row is ignored |

## Resolving, for an orchestrating skill

The effective configuration is resolved **once per run, on the main thread**, by the skill that
orchestrates the work (`engineering-core:pr-self-review`, or a workflow skill that briefs
agents). The merge is done by a script, never by hand.

1. **Find the active packs.** Run the config reader and read `values.packs`:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/engineering-config.mjs" resolve
   ```

   If `packs` is a list, those are the candidates. If it is `null`, look through your skill
   list for every skill id of the form `<name>:conventions`; those plugins are the candidates.
2. **Get each registry path.** Load each candidate's `<name>:conventions` skill with the Skill
   tool and take the path after `Registry file:`. If the skill is not available, pass nothing
   for that pack: the resolver reports it when the pack is listed. Do not read or copy the
   registry's content, and do not merge registries by hand: step 3 does the merge. This holds for
   an agent resolving for itself too.
3. **Run the resolver** with one `--pack` argument per pack found:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/resolve-conventions.mjs" \
     --pack <name>=<registry path> [--pack <name>=<registry path> ...] \
     [--file <changed file> ...]
   ```

   With no pack installed, or `packs: []`, still run it, with no `--pack`: the project's own
   `roles`, `review.routing` and `review.critical` apply without any pack. Its exit code is always 0. It prints JSON:

   | Field | Content |
   |---|---|
   | `packs` | The active packs, in the order applied. |
   | `packsSetBy` | `project` when `packs` came from the file, `discovery` when you found them. |
   | `roles` | Every role → `{ skills, source }`, where `source` is `core`, a pack name, or `project`; for `security-examples` filled by several packs, their names joined with `, `. |
   | `unfilledRoles` | The roles with no skill that the project did not mark as not applicable. |
   | `notApplicableRoles` | The roles the project set to `[]`: no skill, and not reported. |
   | `routing` | The merged rows, each with its `source` (and `mode` for project rows). |
   | `critical` | The merged critical rules, each with its `source`. |
   | `files` | With `--file`: per file, the review `skills`, `skipped`, `unmatched`. |
   | `diagnostics` | `{ level, code, message }` rows: `error`, `warning` or `info`. |

4. **Report.** Name the active packs (and that they were discovered, when `packs` is not set),
   every diagnostic of level `error` or `warning`, and each unfilled role that the work at hand
   would have used, written "no skill for role `<role>`". Do not list a not-applicable role.
5. **Pass it on.** Put the role → skill-id map (and, for a review, the critical list) into every
   agent brief. An agent that is given a map loads the named skills with the Skill tool and
   **does not resolve again**. An agent called without a map resolves by this same procedure
   and says in its return that it did.

`${CLAUDE_PLUGIN_ROOT}` here is the `engineering-core` plugin. A skill of another plugin that
orchestrates work loads this skill and runs the two scripts by the paths this skill shows.

## Writing a pack

- Give the plugin a name of its own: skill ids do not include the marketplace, so two plugins
  with one name collide.
- Depend on `engineering-core`. Do not depend on, or name skills of, another pack: refer to a
  neighbouring concern by its **role** ("validate with the `validation` role's skill").
- Ship `skills/conventions/conventions.json` and the `conventions` skill beside it, as above.
- Declare `detect` and `covers` so setup can recommend the pack and the gap report can see
  what it covers, and `targets` wherever your guidance is written for particular majors.
- Prefix your critical rule ids with your own short name, and never rename one.
- Organisation- or project-specific conventions belong in your own plugin, published from your
  own marketplace and listed in the project's `packs`.
