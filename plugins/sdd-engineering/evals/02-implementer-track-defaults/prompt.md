You are running the BUILD step of `sdd-engineering:run-plan` for a one-unit plan in this
repository. Launch exactly one `sdd-engineering:implementer` agent with the Agent tool, with
`isolation: "worktree"` as run-plan passes it, and pass it the unit brief below, verbatim, as its prompt. Do not edit files, run commands or load skills
yourself: the implementer does the work. When it returns, reply with its return summary
unchanged.

---

## [T1] Greet the visitor by name in the banner  ·  track: ui

- **Files**:
  - `apps/web/src/components/GreetingBanner/greeting.js` — modify: `greetingMessage({ name })`
    greets the visitor by name; keep the current greeting when the name is missing or blank.
  - `apps/web/src/components/GreetingBanner/greeting.test.js` — modify: cover the named
    greeting and the fallback.
  - `apps/web/src/components/GreetingBanner/GreetingBanner.tsx` — modify: take a `name` prop
    and pass it to `greetingMessage`.
  - `apps/web/messages/en.js` — modify: add `greeting.helloName` ("Hello, {name}").
- **Known pitfalls**: "User-facing strings go through `t()` … never hardcode them." — `README.md:8`
- **Definition of done**: `npm test` green (the new tests fail before the change);
  `npm run typecheck` clean.
- **Depends on**: none
- **Acceptance criteria**: AC-1 — When a visitor with a display name views a page, the greeting
  banner shall greet them by that name. Verify: unit — `greeting.test.js`.
- **Role → skill-id map** (resolved once for this run; active packs: node-backend-pack,
  react-next-pack, typescript-pack, zod-pack; no unfilled roles):
  - `language`: `typescript-pack:typescript-expert`
  - `validation`: `zod-pack:zod`
  - `frontend-architecture`: `react-next-pack:frontend-ui-architecture`
  - `frontend-framework`: `react-next-pack:react-best-practices`, `react-next-pack:next-best-practices`
  - `ui-testing`: `react-next-pack:react-testing-library`
  - `backend-architecture`: `node-backend-pack:onion-architecture`
  - `backend-framework`: `node-backend-pack:fastify-best-practices`
  - `data-access`: `node-backend-pack:drizzle-orm-patterns`
  - `schema-design`: `node-backend-pack:postgresql-table-design`
  - `security-examples`: `node-backend-pack:security-examples`, `react-next-pack:security-examples`
- **Added skills**: none.
- **Learnings excerpt**: none recorded for these files.
- **Collisions**: none; no sibling units.
