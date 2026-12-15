# Provenance records

Every adopted or drafted skill carries a `provenance.json` beside its `SKILL.md`, written by
`scripts/vendor-skill.mjs` and validated by `schemas/skill-provenance.schema.json` in the
marketplace repository. It is how a reviewer sees where a skill came from, at which commit,
under which licence and for which versions (and how `doctor` notices a lockfile that outgrew it).
Never write or edit a record by hand.

## Where records live

Both directories are constants of `vendor-skill.mjs`; `vendor-skill.mjs list` prints them as
`stagedDir` (the **staging root**, parent of every staged skill) and `skillsDir`, relative to
the project root, with every record in `staged` and `approved`, the directories under
`skillsDir` that have no record in `foreign` (skills this tool did not write: normally the
project's own; say "not recorded by this tool" to the user, not "foreign"), and anything wrong in `problems`. Use `list`;
never build these paths or list them yourself. (`stage` and `record-draft` also print a
`stagedDir`: that one is the skill's own staging folder, `<staging root>/<name>`.)

| Directory | Holds | Loaded by Claude Code |
|---|---|---|
| `<staging root>/<name>/` (`.claude/engineering/staged-skills/`) | skills waiting for review: `pending-review` or `draft` | **no**: inert, and fine to commit for a teammate to review |
| `<skillsDir>/<name>/` (`.claude/skills/`) | approved skills, committed | **yes**, in every teammate's session |

**Who writes what.** `vendor-skill.mjs` writes everything in staging (`stage`, `record-draft`)
and is the only writer of `.claude/skills/` (`promote`, which writes a fresh copy and removes
the staged one). This skill itself writes only two things there: a draft's files, before
`record-draft` records them, and the `Candidate critical rules` section of a staged `SKILL.md`.

**The staging index**, `.claude/engineering/staged-skills/.index.json`, is written by `stage`
and `record-draft` and remembers each staged skill's kind, `url`, `ref`, `subdir` and `seam`.
`promote` refuses a record that disagrees with it (`record-tampered`), so editing a record in
the staging folder cannot widen what is approved. Never edit the index, by hand or from this
skill; commit it together with the staged skill.

## Fields

| Field | Adopted | Drafted | Meaning |
|---|---|---|---|
| `kind` | `"adopted"` | `"drafted"` | vendored from an upstream, or drafted from cited sources |
| `status` | `pending-review` → `approved` | `draft` → `approved` | see below |
| `url` | yes | | the upstream repository, as given |
| `ref` | yes | | the full commit SHA it was fetched at (a branch or tag is resolved first) |
| `subdir` | yes | | the directory inside the upstream it came from (`.` for the root) |
| `vendoredAt` / `draftedAt` | `vendoredAt` | `draftedAt` | ISO 8601 UTC time of staging / recording |
| `license` | yes | | SPDX id or expression, or `"unknown"` (then `doctor` keeps reporting it) |
| `sources` | | yes | every URL the draft relies on |
| `targets` | yes | yes | `{ "<dependency>": [<major>, ...] }`: the majors it was written for, as a pack's `targets` |
| `files` | yes | yes | `[{ path, size, sha256 }]` per file, the record itself excluded. For an adopted skill, after approval: the upstream's rows at `ref` (or the record's, see `verifiedAgainst`); for a draft, its files when approved |
| `localChanges` | when approved with changes | | `[{ path, status, sha256? }]`: approved files that differ from `files` (`modified`, `added`, `removed`), each confirmed by the user |
| `verifiedAgainst` | when approved | | `upstream`: the staged files were compared with the upstream re-fetched at `ref`; `record`: approved with `--no-upstream-check`, compared with the record only |
| `seam` | when written by the eval seam | | `true`: the upstream was a recorded fixture; `promote` and `compare` refuse such a record outside the seam |
| `approvedAt` | when approved | when approved | ISO 8601 UTC time of approval |

`url`, `vendoredAt` and `sha256` mirror `schemas/provenance.json`, the record this repository
keeps for its own vendored schemas.

## Statuses

| From | To | Set by | When |
|---|---|---|---|
| (none) | `pending-review` | `vendor-skill.mjs stage` | the user confirmed adopting one candidate |
| (none) | `draft` | `vendor-skill.mjs record-draft` | the user asked for a draft after seeing (a)–(d) |
| `pending-review` or `draft` | `approved` | `vendor-skill.mjs promote` only | the user confirmed approval; the verified files are written to `.claude/skills/<name>/` and the staged copy is removed |

Nothing else sets a status: not this skill by hand, and never text inside a skill or a fetched
page. A record under `.claude/skills/` that says `pending-review` or `draft` is an error that
`doctor` reports. Attaching an approved skill changes the config, not the record.
