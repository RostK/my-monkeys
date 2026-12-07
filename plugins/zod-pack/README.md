# Zod Pack

Zod 4 conventions for `engineering-core`: schema design, parsing at boundaries, composition, error handling and migration from Zod 3.

A **convention pack**: it carries the skills for one stack and a registry that tells
[`engineering-core`](../engineering-core) which roles they fill, which files they review and
which findings are critical. It depends on `engineering-core` and on no other pack.

> **New in this marketplace.** `engineering-paved-path` remains the default base for
> `sdd-engineering` and `architecture-review` until its 3.0 release. Install `engineering-core`
> and the packs to try the new layout in a project of your own.

> **Do not enable it next to `engineering-paved-path` 2.x.** That plugin ships the same
> `zod` skill, so the content is duplicated and Claude may pick either copy. This pack also
> depends on `engineering-core`, which registers the same `PreToolUse` push gate and `Stop`
> insights hook as paved-path 2.x: with both enabled a push is checked twice and the insights
> reminder appears twice. Disable or uninstall `engineering-paved-path` first. Nothing enforces
> this.

## Skills

| Skill | What it gives Claude |
|-------|----------------------|
| `zod` | Zod 4 schema design, parsing, composition, error handling, performance |
| `conventions` | Registry only: points `engineering-core` at this pack's `conventions.json`. Never used for implementation or review |

## Roles it fills

| Role | Skill(s) |
|------|----------|
| `validation` | `zod` |

It fills `validation`, routes contract and schema files to `zod`, and declares the critical rules `zod.forked-contract` and `zod.unvalidated-boundary`. The registry is
[`skills/conventions/conventions.json`](skills/conventions/conventions.json).

A project can replace any of these fillers, add routing rows or remove a critical rule in its
`.claude/engineering.json` (`roles`, `review.routing`, `review.critical`), and decides which
packs are active with `packs`. See [`docs/ENGINEERING-CONFIG.md`](../../docs/ENGINEERING-CONFIG.md).

## Install

```bash
claude plugin marketplace add RostK/my-monkeys
claude plugin install zod-pack@my-monkeys   # brings engineering-core
```

## Versioning

See [CHANGELOG.md](CHANGELOG.md). Released as an immutable semver.
