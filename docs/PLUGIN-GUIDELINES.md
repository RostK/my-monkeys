# Plugin authoring guidelines

Conventions for authoring or changing a plugin in this marketplace, `plugins/<name>/`. For the
contribution workflow (setup, local validation, CI), see [`../CONTRIBUTING.md`](../CONTRIBUTING.md).
For the marketplace's on-disk structure and the tag grammar, see [`../README.md`](../README.md).

## `plugin.json` fields

The fields below are what the plugins published in this marketplace use in their
`plugins/<name>/.claude-plugin/plugin.json` ("all" below means every one of them). Verify against those files directly if in doubt — they
are the source of truth, not this table.

| Field | Used by | Notes |
|---|---|---|
| `name` | all | kebab-case (lowercase + hyphens). **Immutable slug** once published — see below. |
| `displayName` | all | The human-readable label shown in UI. Legitimate and expected on every plugin, even though `README.md`'s minimal "add your first plugin" example omits it for brevity. |
| `version` | all | Semver (`X.Y.Z`). **Authoritative** for this plugin — see below. |
| `description` | all | One sentence, what the plugin does. |
| `author` | all | Object: `{ "name": ..., "email": ... }`. |
| `keywords` | all | Array of lowercase strings for discoverability. |
| `license` | all | `"MIT"` on all of them today. |
| `dependencies` | `architecture-review`, `sdd-engineering`, and the four packs | Optional. Array of `{ "name": "<plugin>", "version": "<semver-range>" }`. See "Dependencies" below. |

### `plugin.json` is authoritative for `version`

**`plugins/<name>/.claude-plugin/plugin.json`'s `version` field is the authoritative source of
truth for that plugin's version.** `.claude-plugin/marketplace.json`'s `version` fields are
**generated output** (`npm run gen:marketplace`) and CI enforces they stay in sync
(`npm run check:marketplace`, run inside the `Marketplace validate / validate` check). **Never
hand-edit a `version` field in `.claude-plugin/marketplace.json`.** If you're bumping a plugin's
version, bump it in exactly one place — `plugin.json` — then run `npm run gen:marketplace` and
commit the regenerated `marketplace.json` alongside it.

### Naming

- `name` (both the plugin's own `plugin.json` and its entry in the root `marketplace.json`) must be
  **kebab-case**.
- A plugin's `name` is an **immutable slug** once published. If you want to change how it's
  displayed, change `displayName` — never rename `name`.

## Plugin layout

Each plugin folder ships whichever of the following it needs — not all four are required:

```
plugins/<name>/
├── .claude-plugin/
│   └── plugin.json         # the manifest — see the field table above
├── skills/
│   └── <skill-name>/
│       └── SKILL.md        # one folder per skill
├── commands/
│   └── <command-name>.md   # flat — one file per slash command, no subfolders
├── agents/
│   └── <agent-name>.md     # flat — one file per subagent, no subfolders
└── hooks/                  # optional — lifecycle hooks (e.g. hooks.json + scripts)
```

`skills/` is nested one level (`<skill-name>/SKILL.md`, so a skill can carry its own
`references/`/`assets/` alongside `SKILL.md`); `commands/` and `agents/` are flat (`<name>.md`
directly under the folder, no per-item subfolder).

## Writing a `SKILL.md` `description` for reliable triggering

A skill's `description` frontmatter field is the **only** signal Claude uses to decide whether to
invoke that skill — write it as a triggering spec, not a summary. Follow the pattern already used
throughout this marketplace's own skills (e.g. `plugins/zod-pack/skills/zod/SKILL.md`,
`plugins/react-next-pack/skills/react-best-practices/SKILL.md`):

1. **State what it does** in one clause up front.
2. **State when to use it**, with concrete trigger phrases/scenarios ("Use when defining
   `z.object` schemas, using `z.string` validations, `safeParse`, or `z.infer`" — name the literal
   APIs/keywords a user's request would contain, not an abstract category).
3. **State what it does *not* cover**, naming the sibling skill that does, whenever two skills in
   this marketplace could plausibly both match the same request (e.g. `onion-architecture` covers
   layering and dependency direction and points to `drizzle-orm-patterns` for Drizzle query
   syntax). A disambiguation clause names only skills that are in this marketplace: when the
   out-of-scope topic has no skill here, say what is not covered and name no skill (Zod's
   description excludes form-library integration and OpenAPI client generation that way). This
   clause is what keeps two skills from both firing — or neither firing — on an ambiguous request.

Keep the same discipline for `agents/*.md` and `commands/*.md` frontmatter descriptions: lead with
what it does, then when to invoke it.

## Dependencies

A plugin may declare other marketplace plugins it depends on via `dependencies`, an array of
`{ "name": "<plugin>", "version": "<semver-range>" }`. **A plugin declaring `dependencies` must name
only plugins present in `.claude-plugin/marketplace.json`, with a range satisfied by that plugin's
current version.** The real dependency edges in this marketplace today
(`.claude-plugin/marketplace.json`) satisfy that rule:

- `architecture-review` depends on `engineering-core` (`^1.0.0`).
- `sdd-engineering` depends on `engineering-core` (`^1.0.0`), `research-tools` (`^1.0.0`), and
  `architecture-review` (`^2.0.0`).
- `engineering-paved-path` (deprecated bundle, 3.0.0) depends on `engineering-core` and the four
  packs (`^1.0.0` each).
- `typescript-pack`, `zod-pack`, `react-next-pack` and `node-backend-pack` each depend on
  `engineering-core` (`^1.0.0`), and on nothing else. `engineering-core` has no dependencies.

**This is documentation, not enforcement.** Neither `scripts/validate-manifests.mjs` nor the CI
`Marketplace validate` check resolves these ranges against the depended-on plugin's actual
`version`, and nothing prevents publishing a `dependencies` entry whose range can never be
satisfied by the target plugin's current version. Declare dependencies accurately for the reader's
benefit; don't rely on tooling to catch a mismatch.

## Convention packs

A **convention pack** is a plugin that gives `engineering-core` the conventions of one stack. It
carries ordinary skills plus a registry that says how they fit core's **roles** (`language`,
`validation`, `frontend-architecture`, `backend-architecture` and the others). The contract is
the `engineering-core:roles` skill; the registry format is fixed by
[`schemas/engineering-conventions.schema.json`](../schemas/engineering-conventions.schema.json).

### Rules for a pack in this marketplace

- **Stack-generic.** A pack describes a language, framework or database in terms any project on
  that stack could adopt. It names no company, product, repository or team-specific rule.
- **Organisation- or project-specific conventions do not belong here.** They go in the consumer's
  own plugin, published from the consumer's own marketplace, listed in the project's `packs`,
  and are never contributed to this repository.
- **Depends on `engineering-core` only** (`^1.0.0`). No pack depends on another pack.
- **Names no other pack's skill id** and no `engineering-paved-path:` id, in any file except its
  `CHANGELOG.md`. Refer to a neighbouring concern by role ("the skill that fills the
  `validation` role"). In a routing row, list the role under `roles`, and list the pack's own skill there too (by its role) whenever it fills one of the pack's roles, so a role override carries through routing; `skills` is only for skills that fill no role (`npm run test:conventions` checks this). `npm run lint:skills`
  enforces this (rule `cross-plugin-id`).
- **Ships the registry**: `skills/conventions/conventions.json` and, beside it, a skill named
  `conventions` whose description says it is a registry read by `engineering-core` and not a
  skill for implementation or review work. `npm run test:conventions` validates every registry
  in this repository.
- **Declares `detect`, `covers` and `targets`** in its registry file, so core's `setup` skill can
  recommend the pack and the gap report can see what it teaches. `detect` lists the dependencies or
  file globs that make the pack worth recommending. `covers` lists the technologies its skills
  teach: catalogue ids from core's `data/known-technologies.json`, or inline entries. `targets`
  maps a dependency to the majors the guidance was written for, and only where it is
  version-specific. A technology in `covers` that the catalogue lacks needs either a catalogue
  entry (a core release) or an inline entry in the registry. The shapes are in the
  `engineering-core:roles` skill.
- **Is listed in `known-packs.json`.** After adding or changing a pack, run
  `npm run gen:known-packs` and commit the result; CI runs `npm run check:known-packs`.
- **Critical rule ids** are `<short pack name>.<kebab-name>`, and are never renamed once
  released: projects name them in `review.waivers`. The owner `core` is reserved.
- Adding a pack to this marketplace is a spec-level decision (it changes the catalog and the
  deprecated `engineering-paved-path` bundle). Open an issue first.

### Writing a private conventions pack

Your organisation's or project's own rules go in a plugin of your own. A minimal one:

```
acme-conventions/
├── .claude-plugin/
│   └── plugin.json
└── skills/
    ├── ui-structure/
    │   └── SKILL.md              # your rules, written as an ordinary skill
    └── conventions/
        ├── SKILL.md              # the registry pointer
        └── conventions.json      # the registry
```

`.claude-plugin/plugin.json`:

```json
{
  "name": "acme-conventions",
  "version": "1.0.0",
  "description": "Acme's own engineering conventions for engineering-core.",
  "dependencies": [{ "name": "engineering-core", "version": "^1.0.0" }]
}
```

`skills/conventions/conventions.json`:

```json
{
  "format": 1,
  "roles": { "frontend-architecture": ["acme-conventions:ui-structure"] },
  "routing": [
    { "match": ["apps/web/**"], "roles": ["frontend-architecture"], "bucket": "UI", "why": "Acme's UI layout rules" }
  ],
  "critical": [
    { "id": "acme.cross-feature-import", "roles": ["frontend-architecture"], "rule": "A feature imports another feature's internals" }
  ]
}
```

`skills/conventions/SKILL.md`:

```markdown
---
name: conventions
description: "Registry of acme-conventions, read by engineering-core. Not a skill for implementation or review work. It states where this pack's conventions.json is."
---

# acme-conventions conventions registry

Registry file: ${CLAUDE_SKILL_DIR}/conventions.json
```

Claude Code replaces `${CLAUDE_SKILL_DIR}` with the skill's directory when it loads the skill,
which is how the pack tells core where its registry is.

Then, in the project that uses it, commit `.claude/engineering.json`:

```json
{
  "version": 1,
  "packs": ["typescript-pack", "react-next-pack", "acme-conventions"]
}
```

- `packs` order matters: a later pack replaces an earlier pack's filler for the same role, so
  list your own pack last. A single role can also be set directly with `roles`.
- Give the plugin **a name of its own**. Skill ids do not include the marketplace, so a private
  plugin named like a public pack collides with it.
- Publish it from your own marketplace (a repository with its own
  `.claude-plugin/marketplace.json`) and install it beside `engineering-core`.
- To see what is in effect, run `engineering-core`'s `scripts/resolve-conventions.mjs` with one
  `--pack <name>=<path to its conventions.json>` per pack: it prints each role's skills and the
  layer they came from, and reports a listed pack that is not installed, two packs filling one
  role, an unknown role and a malformed registry.

## Registering a new plugin

1. Create `plugins/<name>/.claude-plugin/plugin.json` with at minimum `name`, `displayName`,
   `version`, `description`, `author`, `keywords`, and `license` (see the field table above).
2. Add at least one component under `skills/`, `commands/`, `agents/`, or (optionally) `hooks/` —
   see "Plugin layout" above.
3. Register it in the root `.claude-plugin/marketplace.json`. `source` is **repo-root-relative**
   (there is no `pluginRoot` key) — e.g. `"./plugins/<name>"`, resolved as
   `resolve(REPO_ROOT, entry.source)`. Do not hand-write the `version` field there; run
   `npm run gen:marketplace` to generate it from `plugin.json`.
4. Run `npm run validate:manifests` locally before opening a PR (see
   [`../CONTRIBUTING.md`](../CONTRIBUTING.md) for the full local-validation loop).

## Releasing

Once your change lands on `main`, cutting a release (bumping `version` and tagging it) is covered in
[`../RELEASES.md`](../RELEASES.md) — this document is about authoring the plugin, not the release
mechanics.
