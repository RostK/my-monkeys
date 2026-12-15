# Skill routing — which skills review which files

This skill ships no routing table of its own. The table is **data**: every active convention pack
contributes rows through its registry, and the project adds its own in
`.claude/engineering.json`. `scripts/resolve-conventions.mjs` merges them once per review
(`engineering-core:roles` defines the layers and the format) and prints the result. This file
says how to read that result.

## The merged rows

Each row of the resolver's `routing` output has:

| Field | Meaning |
|---|---|
| `match` | Glob(s) on repository-relative paths. |
| `skills` | The skill ids that review a matching file. |
| `bucket`, `why` | (pack rows) The kind of file the row is for, and what its skills look for there. |
| `mode` | `add` for every pack row and for project rows by default; `replace` on a project row. |
| `source` | The pack that contributed the row, or `project`. |

When you pass the changed files with `--file`, the resolver also prints `files`: for each file,
the skills that review it, whether project routing skipped it, and whether no row matched it.
That is the starting point for the buckets:

- A file matched by several rows is reviewed under all of them: the skills add up. Group files
  that share a row into one **bucket**, named by the row's `bucket` (or by its skills when the
  row has no name).
- A project row with `mode: "replace"` overrides every pack row for the files it matches: only
  the `replace` rows' skills plus `review.extraSkills` review the file. With `skills: []` the
  file is skipped and listed as "skipped by project routing".
- `review.extraSkills` are already added to every reviewed file in `files`.

**The globs are examples of where a kind of file usually lives.** Match by **role in the
codebase**, not only by the exact path. Where the project's instructions (`CLAUDE.md`,
`AGENTS.md`, `.claude/rules/*.md`, read in procedure step 1.5) say where a kind of file lives,
use that: a file that plainly is what a row's `bucket` and `why` describe belongs to that row
even when no glob matches it, and a file a glob catches by accident does not. Say in the report
when you routed a file by role against the globs.

## Cross-cutting — any file touching auth / secrets / user input / uploads / an endpoint

Whatever the rows say, such a file is also reviewed against:

- **engineering-core:security** (OWASP Top 10:2025) — authz/IDOR, injection, secret handling,
  upload safety, input validation. Secrets flow through the app's configured secret store,
  are never logged and never reach a client bundle.
- the skills that fill the **`security-examples`** role, when the file is on a stack one of them
  covers. They hold that stack's unsafe/safe code pairs; the method is the core skill's.

## When a file matches nothing

Review it against the skills that fill the **`language`** role, if any, plus
**engineering-core:security**. The resolver marks such a file `unmatched`. If the `language`
role is unfilled, say "no skill for role `language`" in the report and review the file against
`engineering-core:security` alone. If nothing applies at all, note it as "unrouted — manual
eyeball" rather than silently dropping it.

Two things decide whether a file gets this fallback, and the resolver applies both:

- A pack row does not reach into a dot-directory (`.claude/`, `.github/`) unless its glob
  names that directory. `.claude/hooks/scope-gate.mjs` is not a UI file because a pack lists
  `**/hooks/**`; it is unmatched and gets the fallback above.
- A project `review.routing` row with `mode: "add"` that matches a file no pack row matches
  adds to the fallback: the file is reviewed against the `language` skills,
  `engineering-core:security` and the row's skills. The resolver then reports
  `unmatched: false` with `sources: ["project"]`. Only a `mode: "replace"` row takes the
  fallback away. Take the skills from the resolver's `files`; do not work them out again.

## When no pack is active

With no pack (none installed, or `packs: []`) there are no pack rows. Every file is then
reviewed as "matches nothing" above, plus any project rows. Say so in the report and name the
unfilled roles; do not invent a skill id and do not stop.

## Files to skip (not reviewed)

- For example `**/*.md`, docs, `*.json` fixtures, lockfiles, generated `dist/` — unless the
  change is the point of the PR.
- `engineering-core:engineering-insights`, `engineering-core:roles`, every `<pack>:conventions`
  registry skill and any other non-review skill are **not** review rubrics and never run here.

## Unavailable skills

A skill a row names that is not available in this session (not in your skill list, or the Skill
tool cannot load it) is reported as "unavailable project review skill", whether the row came from
the project or from a pack. The review goes on without it and it is never counted as critical.

## Project rows (`.claude/engineering.json`)

- `review.extraSkills` — added to every reviewed file.
- `review.routing` rows — `mode: "add"` (default), `mode: "replace"`, and `replace` with
  `skills: []`, as above. The files-to-skip list may also be overridden this way.

**Always reviewed:** `.claude/engineering.json`. No routing row and no skip rule above (it is a
`*.json` file) removes it from review. A change to it that weakens the gate (lowers
`review.gate`, leaves a command ungated that was gated before, adds a `replace` row, adds a
`review.waivers` entry, or disables a critical rule through `review.critical`) is a `major`
finding, as `references/severity-rubric.md` defines it.
