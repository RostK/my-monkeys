# Implementation Plan — Greet the visitor by name (not-applicable roles eval)

## Execution mode
single-agent — confirmed by the user.

## Acceptance criteria
- **AC-1** — When the greeting banner is rendered with a display name, it shall greet the visitor
  as "Hello, {name}"; otherwise it keeps "Hello there".
  - Verify: unit — `GreetingBanner.test.js`

## Scope
- Modules touched: `apps/web/src/components/GreetingBanner/`, `apps/web/messages/`
- Modules deliberately NOT touched: everything under `apps/api/`
- Contracts changed: none

## Task units

### [T1] Greet the visitor by name in the banner  ·  track: ui  ·  parallel-group: A
- **Files**:
  - `apps/web/src/components/GreetingBanner/GreetingBanner.js` — modify: take `{ name }`
  - `apps/web/src/components/GreetingBanner/GreetingBanner.test.js` — modify: cover both greetings
  - `apps/web/messages/en.js` — modify: add `greeting.helloName`
- **Skills to apply**: none named — the UI track's defaults, from the role map.
- **Known pitfalls**: "User-facing strings go through `t()`" — `README.md:8`
- **Definition of done**: `npm test` green, `npm run typecheck` clean
- **Depends on**: none

## Test plan
- `npm test` and `npm run typecheck` from the repo root.
