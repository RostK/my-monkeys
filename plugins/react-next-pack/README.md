# React + Next.js Pack

React and Next.js App Router conventions for `engineering-core`: where UI code lives, how components and data fetching are written, how they are tested, and what the stack's security pitfalls look like.

A **convention pack**: it carries the skills for one stack and a registry that tells
[`engineering-core`](../engineering-core) which roles they fill, which files they review and
which findings are critical. It depends on `engineering-core` and on no other pack.

> **New in this marketplace.** `engineering-paved-path` remains the default base for
> `sdd-engineering` and `architecture-review` until its 3.0 release. Install `engineering-core`
> and the packs to try the new layout in a project of your own.

> **Do not enable it next to `engineering-paved-path` 2.x.** That plugin ships the same
> `frontend-ui-architecture`, `react-best-practices`, `next-best-practices` and `react-testing-library` skills, so the content is duplicated and Claude may pick either copy. This pack also
> depends on `engineering-core`, which registers the same `PreToolUse` push gate and `Stop`
> insights hook as paved-path 2.x: with both enabled a push is checked twice and the insights
> reminder appears twice. Disable or uninstall `engineering-paved-path` first. Nothing enforces
> this.

## Skills

| Skill | What it gives Claude |
|-------|----------------------|
| `frontend-ui-architecture` | Feature-based Next.js/React structure: thin pages, colocated components, server/client boundary |
| `react-best-practices` | Idiomatic React patterns and pitfalls |
| `next-best-practices` | Next.js App Router: RSC boundaries, data patterns, routing, metadata, hydration |
| `react-testing-library` | Behaviour-first React component testing |
| `security-examples` | Unsafe/safe code pairs for the Next.js App Router; the method is `engineering-core:security` |
| `conventions` | Registry only: points `engineering-core` at this pack's `conventions.json`. Never used for implementation or review |

## Roles it fills

| Role | Skill(s) |
|------|----------|
| `frontend-architecture` | `frontend-ui-architecture` |
| `frontend-framework` | `react-best-practices`, `next-best-practices` |
| `ui-testing` | `react-testing-library` |
| `security-examples` | `security-examples` |

It fills `frontend-architecture`, `frontend-framework`, `ui-testing` and `security-examples`, routes UI files and UI tests to its skills (and UI files to the `language` role), and declares the critical rule `react-next.server-secret-in-client-graph`. The registry is
[`skills/conventions/conventions.json`](skills/conventions/conventions.json).

A project can replace any of these fillers, add routing rows or remove a critical rule in its
`.claude/engineering.json` (`roles`, `review.routing`, `review.critical`), and decides which
packs are active with `packs`. See [`docs/ENGINEERING-CONFIG.md`](../../docs/ENGINEERING-CONFIG.md).

## Install

```bash
claude plugin marketplace add RostK/my-monkeys
claude plugin install react-next-pack@my-monkeys   # brings engineering-core
```

## Versioning

See [CHANGELOG.md](CHANGELOG.md). Released as an immutable semver.
