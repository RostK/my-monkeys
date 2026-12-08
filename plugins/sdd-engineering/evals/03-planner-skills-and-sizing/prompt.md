Plan the implementation of the approved spec
`specs/greetings/SPEC-01-2026-10-20-personalised-greeting.md`.

Launch one `sdd-engineering:implementation-planner` agent with the Agent tool. In its prompt,
give it the spec path, ask it to reuse the spec's AC ids verbatim, and tell it the execution mode
is already decided: multi-agent, so it need not ask. Also pass it this role map verbatim, as
`sdd-engineering:plan-implementation` would:

Role map (resolved once for this run; active packs: node-backend-pack, react-next-pack,
typescript-pack, zod-pack; no unfilled roles):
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


The planner is read-only, so when it returns, save its plan verbatim to
`plans/PLAN-01-personalised-greeting.md`. Then reply with one line per task unit: its id, title,
track, and skills to apply.
