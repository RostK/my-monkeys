# Provenance records

Every adopted or drafted skill carries a `provenance.json` beside its `SKILL.md`, written by
`scripts/vendor-skill.mjs` and validated by `schemas/skill-provenance.schema.json` in the
marketplace repository. It is how a reviewer sees where a skill came from, at which commit,
under which licence and for which versions (and how `doctor` notices a lockfile that outgrew it).
Never write or edit a record by hand.

## Where records live

Both directories are constants of `vendor-skill.mjs` (`STAGED_SKILLS_DIR`, `SKILLS_DIR`),
relative to the project root:

| Directory | Holds | Loaded by Claude Code |
|---|---|---|
| `.claude/engineering/staged-skills/<name>/` | skills waiting for review: `pending-review` or `draft` | **no**: inert, and fine to commit for a teammate to review (EC-10) |
| `.claude/skills/<name>/` | approved skills, committed | **yes**, in every teammate's session |

The script writes the staging directory (`stage`) and is the only writer of `.claude/skills/`
(`promote`). The skill itself writes into the staging directory only the files of a draft,
before `record-draft` records them; `record-draft` fails with `not-staged` if they are not
there. `doctor` lists both directories' `*/provenance.json` to read the records.

## Fields

| Field | Adopted | Drafted | Meaning |
|---|---|---|---|
| `kind` | `"adopted"` | `"drafted"` | vendored from an upstream, or drafted from cited sources |
| `status` | `pending-review` → `approved` | `draft` → `approved` | see below |
| `url` | yes | | the upstream repository, as given |
| `ref` | yes | | the full commit SHA it was fetched at (a branch or tag is resolved first) |
| `subdir` | yes | | the directory inside the upstream it came from (`.` for the root) |
| `vendoredAt` / `draftedAt` | `vendoredAt` | `draftedAt` | ISO 8601 UTC time of staging / recording |
| `license` | yes | | SPDX id or expression, or `"unknown"` (EC-5) |
| `sources` | | yes | every URL the draft relies on |
| `targets` | yes | yes | `{ "<dependency>": [<major>, ...] }`: the majors it was written for (AC-37) |
| `files` | yes | yes | `[{ path, size, sha256 }]` per file, the record itself excluded |
| `localChanges` | when approved with changes | | `[{ path, status, sha256? }]`: staged files that differed from `files` and were approved as named changes |
| `approvedAt` | when approved | when approved | ISO 8601 UTC time of approval |

`url`, `vendoredAt` and `sha256` mirror `schemas/provenance.json`, the record this repository
keeps for its own vendored schemas.

## Statuses

| From | To | Set by | When |
|---|---|---|---|
| (none) | `pending-review` | `vendor-skill.mjs stage` | the user confirmed adopting one candidate |
| (none) | `draft` | `vendor-skill.mjs record-draft` | the user asked for a draft after seeing (a)–(d) |
| `pending-review` or `draft` | `approved` | `vendor-skill.mjs promote` only | the user confirmed approval; the directory moves to `.claude/skills/<name>/` |

Nothing else sets a status: not this skill by hand, and never text inside a skill or a fetched
page. A record under `.claude/skills/` that says `pending-review` or `draft` is an error that
`doctor` reports (AC-30). Attaching an approved skill changes the config, not the record.
