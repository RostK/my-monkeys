# Spec index

Every SDD spec in this repository, newest last. `SPEC-NN` ids are **globally unique** and never
reused. Files live at `specs/<module>/SPEC-NN-YYYY-MM-DD-<slug>.md`.

Status: `draft` → `approved` → `implemented` (or `superseded`). A spec with any open
`[NEEDS CLARIFICATION]` marker stays `draft`. "Revisit before execution" marks an approved spec whose
header names a re-check to run once the specs it depends on are implemented.

| Spec ID | Date | Feature | Module | Status | Supersedes | File |
| --- | --- | --- | --- | --- | --- | --- |
| SPEC-01 | 2026-07-14 | Lexical search engine (MiniSearch/BM25) + baked keyword enrichment | `site` | **approved** | `docs/SPEC-marketplace-ui.md` §5–§6 (embeddings + RRF), in part | [specs/site/SPEC-01-2026-07-14-lexical-search-and-keyword-index.md](site/SPEC-01-2026-07-14-lexical-search-and-keyword-index.md) |
| SPEC-02 | 2026-07-16 | Governance documents, marketplace CI validation, and an authoritative release-tag invariant | `repo` | **approved** | — | [specs/repo/SPEC-02-2026-07-16-governance-docs-ci-and-release-tagging.md](repo/SPEC-02-2026-07-16-governance-docs-ci-and-release-tagging.md) |
| SPEC-03 | 2026-12-03 | Paved-path defect fixes (pr-gate registration, Zod 4, stack-neutral security, generic onion) and project-instruction precedence | `engineering-paved-path` | **implemented** (PLAN-03: wave A 2026-12-04, release 2026-12-06) | — | [specs/engineering-paved-path/SPEC-03-2026-12-03-paved-path-defects-and-project-precedence.md](engineering-paved-path/SPEC-03-2026-12-03-paved-path-defects-and-project-precedence.md) |
| SPEC-04 | 2026-12-03 | Committed project config file (`.claude/engineering.json`) for spec/plan dirs, worktree mode, review gate, and insights routing | `sdd-engineering` | **implemented** (PLAN-04, 2026-12-06) | — | [specs/sdd-engineering/SPEC-04-2026-12-03-project-config-and-configurable-workflow.md](sdd-engineering/SPEC-04-2026-12-03-project-config-and-configurable-workflow.md) |
| SPEC-05 | 2026-12-03 | Split paved-path into `engineering-core` + stack packs with a `<pack>:conventions` role registry | `repo` | **implemented** (PLAN-05: R1 2026-12-07, R2 cut-over 2026-12-07) | `docs/SPEC-sdd-engineering-plugins.md` dependency graph + preload map, in part | [specs/repo/SPEC-05-2026-12-03-engineering-core-and-stack-packs.md](repo/SPEC-05-2026-12-03-engineering-core-and-stack-packs.md) |
| SPEC-06 | 2026-12-03 | Repo setup skill: config proposal, skill-gap detection, and opt-in research of published best practices and critical-issue detectors | `engineering-core` | **implemented** (PLAN-06, 2026-12-09) | — | [specs/engineering-core/SPEC-06-2026-12-03-repo-setup-gap-detection-and-practice-research.md](engineering-core/SPEC-06-2026-12-03-repo-setup-gap-detection-and-practice-research.md) |

## Note on `docs/SPEC-*.md`

The two pre-SDD design documents — `docs/SPEC-marketplace-ui.md` and
`docs/SPEC-sdd-engineering-plugins.md` — predate this index and do not follow the
`SPEC-NN-YYYY-MM-DD-<slug>` convention. They are **not** tracked here and keep their own ids.
