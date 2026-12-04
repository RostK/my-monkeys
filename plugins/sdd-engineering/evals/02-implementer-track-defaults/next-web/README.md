# greeting-app

A tiny two-track app used as an eval fixture.

## Tracks

- **`apps/web` — UI (`track: ui`).** A Next.js App Router app with React Server Components,
  in TypeScript (`apps/web/package.json`). User-facing strings go through `t()`
  (`apps/web/src/i18n/index.js`) with keys in `apps/web/messages/en.js`; never hardcode them.
  Colours and spacing come from the design tokens in `apps/web/src/styles/tokens.js`; never
  inline a literal colour. A component lives in its own folder under
  `apps/web/src/components/<Name>/`. What a component shows is decided in a plain `.js` module
  beside it (for example `greeting.js`), tested with `node:test`; the `.tsx` component renders
  that result.
- **`apps/api` — backend (`track: backend`).** Modules follow
  `routes.js → service.js → repository.js`, registered in `apps/api/src/app.js`. Only a
  repository touches the database (`apps/api/src/db/`). Services are pure and take their
  repository as an argument.

## Commands

- `npm test` — every `*.test.js` (Node's built-in test runner). Runs without an install.
- `npm run typecheck` — `node --check` over every `.js` file under `apps/`.
- `apps/web`: `npm run test:ui` (React Testing Library) needs `npm install` there, which this
  checkout has not run.
