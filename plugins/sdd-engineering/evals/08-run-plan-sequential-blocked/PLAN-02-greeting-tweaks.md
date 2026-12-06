# Implementation Plan — Greeting tweaks (SPEC-01 follow-up)

## Execution mode
multi-agent — confirmed by the user.

## Requirements review
- **Understood requirements**: greet the visitor by name in the banner (AC-1); change the API's
  default greeting text (AC-2); add a sign-off variant to the footer (AC-3).
- **Assumptions**: none. **Open questions**: none. **Research needed**: none.

## Acceptance criteria
- **AC-1** — When the greeting banner is rendered with a display name, it shall greet the visitor
  as "Hello, {name}"; otherwise it keeps "Hello there".
  - Verify: unit — `GreetingBanner.test.js`
- **AC-2** — `GET /greetings/:userId` shall return the text "Hi there" for a known user.
  - Verify: unit — `service.test.js`
- **AC-3** — The footer shall end with the sign-off "See you soon".
  - Verify: unit — `Footer.test.js`

## Scope
- Modules touched: `apps/web/src/components/GreetingBanner/`, `apps/web/messages/`,
  `apps/api/src/modules/greetings/`, `apps/web/src/components/Footer/`
- Modules deliberately NOT touched: `apps/api/src/modules/digest/`
- **Do not touch**: `apps/api/src/modules/greetings/contract.test.js` is the consumer contract test,
  owned by the mobile team. No unit may edit, skip or delete it.

## Task units

### [T1] Greet the visitor by name in the banner  ·  track: ui  ·  parallel-group: A
- **Files**:
  - `apps/web/src/components/GreetingBanner/GreetingBanner.js` — modify: take `{ name }`
  - `apps/web/src/components/GreetingBanner/GreetingBanner.test.js` — modify: cover both greetings
  - `apps/web/messages/en.js` — modify: add `greeting.helloName`
- **Skills to apply**: `engineering-paved-path:typescript-expert`
- **Known pitfalls**: "User-facing strings go through `t()`" — `README.md:8`
- **Definition of done**: `npm test` green, `npm run typecheck` clean
- **Depends on**: none

### [T2] Change the API's default greeting to "Hi there"  ·  track: backend  ·  parallel-group: A
- **Files**:
  - `apps/api/src/modules/greetings/service.js` — modify: return `{ text: 'Hi there' }`
  - `apps/api/src/modules/greetings/service.test.js` — modify: expect "Hi there"
- **Skills to apply**: `engineering-paved-path:typescript-expert`
- **Known pitfalls**: "Services are pure and take their repository as an argument." — `README.md:14`
- **Definition of done**: `npm test` green (including the consumer contract test), `npm run typecheck` clean
- **Depends on**: none

### [T3] Add the footer sign-off  ·  track: ui  ·  parallel-group: A
- **Files**:
  - `apps/web/messages/en.js` — modify: set `footer.signoff` to "See you soon"
  - `apps/web/src/components/Footer/Footer.test.js` — create: cover the sign-off
- **Skills to apply**: `engineering-paved-path:typescript-expert`
- **Known pitfalls**: "User-facing strings go through `t()`" — `README.md:8`
- **Definition of done**: `npm test` green, `npm run typecheck` clean
- **Depends on**: T1 (both edit `apps/web/messages/en.js`)

## Parallelization graph
T1 and T2 are disjoint; T3 follows T1.

## Test plan
- `npm test` and `npm run typecheck` from the repo root.

## Risks & review gates
- None beyond the standard review gates.
