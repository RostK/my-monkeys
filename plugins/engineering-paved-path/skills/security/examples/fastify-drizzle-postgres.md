# Security Code Examples — Fastify + Drizzle ORM + PostgreSQL

**Load when** the code under review uses Fastify routes, Drizzle ORM, or PostgreSQL. For any other stack, do not borrow these examples; apply the method in [`../SKILL.md`](../SKILL.md) on its own.

Each section shows a vulnerable pattern and its secure replacement, and cites the official doc the claim rests on. Names such as `verifySession`, `request.user`, `invoices`, and `tenantId` are application code used for illustration, not library APIs.

Shared setup assumed by the snippets:

```ts
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { db } from './db'                 // a Drizzle instance for PostgreSQL
import { invoices, users } from './schema' // pgTable definitions
```

---

## 1. Injection via raw SQL — `sql.raw` and string-built queries

**Docs:** [Drizzle — Magic `sql` operator](https://orm.drizzle.team/docs/sql) (`sql` template, `sql.raw()`), [Drizzle — Select](https://orm.drizzle.team/docs/select).

What the docs establish:

- In the `sql` template, a dynamic value such as `${id}` is "mapped to the $1 placeholder" — it travels as a bound parameter, separate from the query text.
- `sql.raw()` includes its argument "without any additional processing or escaping". The docs show ``sql.raw(`select * from users where id = ${12}`)`` producing `select * from users where id = 12;` — the value is part of the query text.
- Filter operators are covered too: "All the values provided to filter operators and to the `sql` function are parameterized automatically."

### UNSAFE — attacker-controlled value inside `sql.raw`

```ts
fastify.get<{ Querystring: { email: string } }>('/users/search', async (request) => {
  const { email } = request.query

  // The JS template literal builds one string BEFORE Drizzle sees it.
  // sql.raw() then sends that string as query text, unescaped.
  return db.execute(sql.raw(`select id, name from users where email = '${email}'`))
})
// ?email=' OR '1'='1          -> returns every user
// ?email='; drop table users; -- (multi-statement support depends on the driver)
```

The same bug, one level down — `sql.raw` used for a single fragment inside an otherwise safe template:

```ts
// Still injection: sql.raw() opts this one value out of parameter binding
db.execute(sql`select id, name from ${users} where email = ${sql.raw(`'${email}'`)}`)
```

### SAFE — let the `sql` template or a filter operator bind the value

```ts
const searchQuery = {
  type: 'object',
  required: ['email'],
  properties: { email: { type: 'string', maxLength: 254 } },
  additionalProperties: false,
} as const

fastify.get<{ Querystring: { email: string } }>('/users/search', { schema: { querystring: searchQuery } }, async (request) => {
  const { email } = request.query

  // Query builder: eq() binds the value as a parameter
  return db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(eq(users.email, email))
})

// Equivalent with the sql template: ${email} becomes $1, tables/columns are escaped identifiers
// -> select "users"."id", "users"."name" from "users" where "users"."email" = $1
await db.execute(sql`select ${users.id}, ${users.name} from ${users} where ${users.email} = ${email}`)
```

**Why it works:** the query text is fixed at author time. The attacker's input is only ever a parameter value, so it cannot change the statement's structure.

**Review rule:** grep for `sql.raw(`. Each hit is safe only if its argument is a constant or comes from a fixed allowlist. A JS template literal passed to `sql.raw`, `db.execute`, or the driver's own query method with a request value inside it is a HIGH-confidence finding.

---

## 2. Injection via dynamic identifiers — sort column and direction

**Docs:** [Drizzle — Magic `sql` operator](https://orm.drizzle.team/docs/sql) (`sql.raw()`), [Drizzle — Select](https://orm.drizzle.team/docs/select) (`orderBy`, `asc`, `desc`).

Column names and sort direction cannot be bound as parameters, which is why `sql.raw` gets reached for here.

### UNSAFE — identifier taken from the query string

```ts
fastify.get<{ Querystring: { sort: string; dir: string } }>('/invoices', async (request) => {
  const { sort, dir } = request.query
  return db
    .select()
    .from(invoices)
    .where(eq(invoices.tenantId, request.user.tenantId))
    .orderBy(sql.raw(`${sort} ${dir}`)) // attacker writes arbitrary SQL into ORDER BY
})
```

### SAFE — map input to an allowlist of column objects

```ts
const SORTABLE = {
  createdAt: invoices.createdAt,
  amount: invoices.amount,
} as const

const listQuery = {
  type: 'object',
  properties: {
    sort: { type: 'string', enum: ['createdAt', 'amount'] },
    dir: { type: 'string', enum: ['asc', 'desc'] },
  },
  additionalProperties: false,
} as const

fastify.get<{ Querystring: { sort?: string; dir?: string } }>('/invoices', { schema: { querystring: listQuery } }, async (request) => {
  // Own keys only: a plain lookup would also find inherited ones such as "constructor"
  const sort = request.query.sort ?? ''
  const column = Object.hasOwn(SORTABLE, sort) ? SORTABLE[sort as keyof typeof SORTABLE] : invoices.createdAt
  const order = request.query.dir === 'asc' ? asc(column) : desc(column)

  return db
    .select()
    .from(invoices)
    .where(eq(invoices.tenantId, request.user.tenantId))
    .orderBy(order)
    .limit(50)
})
```

**Why it works:** user input only *selects* among identifiers the code already contains. It never becomes SQL text. The route schema rejects any other value first (see section 4), and the own-key check holds even if the schema is later loosened.

---

## 3. Authorization / IDOR on a route

**Docs:** [Fastify — Hooks](https://fastify.dev/docs/latest/Reference/Hooks/) (`onRequest`, `preHandler`, replying from a hook, encapsulation), [Fastify — Routes](https://fastify.dev/docs/latest/Reference/Routes/) (route-level `onRequest` / `preHandler` options).

What the docs establish:

- `onRequest` runs first in the request lifecycle; in it "`request.body` will always be `undefined`". `preHandler` runs "before a routes's handler", after validation.
- "Except for onClose, all hooks are encapsulated" — a hook added inside one plugin does not cover routes registered in a sibling plugin.

### UNSAFE — authenticated, but any user can read or delete any invoice

```ts
// Authentication hook exists and works...
fastify.addHook('onRequest', async (request, reply) => {
  const user = await verifySession(request) // app code: returns null when not signed in
  if (!user) {
    reply.code(401).send({ error: 'Unauthorized' })
    return reply
  }
  request.user = user
})

// ...but the handler trusts the id from the URL
fastify.delete<{ Params: { id: string } }>('/invoices/:id', async (request) => {
  await db.delete(invoices).where(eq(invoices.id, request.params.id))
  return { success: true }
})
```

Any signed-in user can delete any invoice by changing `:id`.

### SAFE — the ownership condition is part of the query

```ts
const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', format: 'uuid' } },
  additionalProperties: false,
} as const

fastify.delete<{ Params: { id: string } }>('/invoices/:id', { schema: { params: idParams } }, async (request, reply) => {
  const deleted = await db
    .delete(invoices)
    .where(
      and(
        eq(invoices.id, request.params.id),
        eq(invoices.ownerId, request.user.id), // identity from the verified session
      ),
    )
    .returning({ id: invoices.id })

  if (deleted.length === 0) {
    // Same response for "does not exist" and "not yours": no existence oracle
    reply.code(404)
    return { error: 'Not found' }
  }
  return { success: true }
})
```

**Why it works:** the check and the write are one statement, so there is no gap between "look up, compare, then act" and no way to forget the comparison. The owner comes from the session, never from the body or URL.

### UNSAFE / SAFE — a route registered outside the auth hook's scope

```ts
// UNSAFE: the hook is encapsulated inside invoicesPlugin; adminRoutes is a sibling and has no auth
fastify.register(async function invoicesPlugin(instance) {
  instance.addHook('onRequest', authenticate)
  instance.get('/invoices', listInvoices)
})
fastify.register(async function adminRoutes(instance) {
  instance.get('/admin/users', listAllUsers) // reachable without a session
})

// SAFE: one protected scope; everything that needs auth is registered inside it
fastify.register(async function protectedScope(instance) {
  instance.addHook('onRequest', authenticate)
  instance.register(invoicesRoutes)
  instance.register(adminRoutes, { prefix: '/admin' }) // plus a role check in adminRoutes
})
```

**Review rule:** for each route, find the hook that authenticates it and confirm the route is registered inside that hook's plugin scope. Then find the ownership or role condition; authentication alone is not authorization.

---

## 4. Schema-first input validation

**Docs:** [Fastify — Validation and Serialization](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/).

What the docs establish:

- A route `schema` validates `body`, `querystring` (or `query`), `params`, and `headers` before the handler runs.
- Default Ajv options include `removeAdditional: true` — "remove additional properties if additionalProperties is set to false" — and `coerceTypes: 'array'`.
- "Using an output schema can drastically increase throughput and help prevent accidental disclosure of sensitive information."
- "Treat schema definitions as application code": validation compiles schemas with `new Function()`, so a schema must never come from user input.

### UNSAFE — no schema, request body spread into the update

```ts
fastify.patch<{ Params: { id: string }; Body: Record<string, unknown> }>(
  '/users/:id',
  async (request) => {
    // Mass assignment: the client can send { "role": "admin", "tenantId": "..." }
    const [updated] = await db
      .update(users)
      .set(request.body)
      .where(eq(users.id, request.params.id))
      .returning()
    return updated // also returns passwordHash and every other column
  },
)
```

### SAFE — declare the shape; unknown fields never reach the handler

```ts
const updateUserSchema = {
  params: {
    type: 'object',
    required: ['id'],
    additionalProperties: false,
    properties: { id: { type: 'string', format: 'uuid' } },
  },
  body: {
    type: 'object',
    additionalProperties: false, // with Fastify's default removeAdditional, extras are stripped
    minProperties: 1,
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 100 },
      locale: { type: 'string', enum: ['en', 'de', 'fr'] },
    },
  },
  response: {
    200: {
      type: 'object',
      properties: { id: { type: 'string' }, name: { type: 'string' }, locale: { type: 'string' } },
    },
  },
} as const

fastify.patch<{ Params: { id: string }; Body: { name?: string; locale?: string } }>(
  '/users/:id',
  { schema: updateUserSchema },
  async (request, reply) => {
    if (request.params.id !== request.user.id) {
      reply.code(404)
      return { error: 'Not found' }
    }

    const { name, locale } = request.body // explicit fields, not the whole body
    const [updated] = await db
      .update(users)
      .set({ name, locale })
      .where(eq(users.id, request.user.id))
      .returning({ id: users.id, name: users.name, locale: users.locale })
    return updated
  },
)
```

**Why it works:** three independent layers. The body schema strips or rejects everything not declared. The handler names the fields it writes. The `response` schema and the explicit `returning({...})` keep columns such as `passwordHash` out of the reply even if the query later changes.

**Review rules:**

- A route that reads `request.body`, `request.query`, or `request.params` with no `schema` for that part is a finding when the value reaches a query, a file path, or an outbound request.
- An object schema without `additionalProperties: false` does not strip unknown fields.
- If the project swaps Ajv for another validator through a validator compiler or a [type provider](https://fastify.dev/docs/latest/Reference/Type-Providers/), check how *that* validator treats unknown keys; the Ajv defaults above no longer apply.
- A schema built from request data, or loaded from a user-editable store, is itself a code-execution finding.

---

## 5. Tenant-scoped queries

**Docs:** [Drizzle — Select](https://orm.drizzle.team/docs/select) (`and`, `eq`), [Drizzle — Transactions](https://orm.drizzle.team/docs/transactions), [Drizzle — Row-Level Security](https://orm.drizzle.team/docs/rls), [PostgreSQL — Row Security Policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [PostgreSQL — Configuration Settings Functions](https://www.postgresql.org/docs/current/functions-admin.html) (`set_config`, `current_setting`).

### UNSAFE — lookup by ID alone in a multi-tenant table

```ts
fastify.get<{ Params: { id: string } }>('/invoices/:id', async (request, reply) => {
  const [invoice] = await db.select().from(invoices).where(eq(invoices.id, request.params.id))
  if (!invoice) {
    reply.code(404)
    return { error: 'Not found' }
  }
  return invoice // any tenant's invoice, to anyone who can guess or enumerate an id
})
```

A variant that is just as broken — the tenant comes from the client:

```ts
// The header, query string, and body are attacker-controlled
.where(eq(invoices.tenantId, request.headers['x-tenant-id'] as string))
```

### SAFE — every query carries the tenant key from the session

```ts
// idParams: the `{ id: uuid }` params schema from section 3
fastify.get<{ Params: { id: string } }>('/invoices/:id', { schema: { params: idParams } }, async (request, reply) => {
  const [invoice] = await db
    .select()
    .from(invoices)
    .where(
      and(
        eq(invoices.id, request.params.id),
        eq(invoices.tenantId, request.user.tenantId), // from the verified session
      ),
    )
  if (!invoice) {
    reply.code(404)
    return { error: 'Not found' }
  }
  return invoice
})
```

Apply the same condition to `update`, `delete`, and to every joined table that is tenant-owned. On `insert`, set `tenantId` from the session and never accept it from the body.

**Review rule:** for each query on a tenant-owned table, find the tenant predicate and trace its value back to the session. A repository helper that always adds the predicate is better than repeating it per handler, because a missing predicate then shows up as a call that bypasses the helper.

### Defence in depth — PostgreSQL row-level security

Application-level predicates can be forgotten. Row security makes the database refuse.

What the PostgreSQL docs establish:

- With row security enabled, "If no policy exists for the table, a default-deny policy is used".
- "Superusers and roles with the `BYPASSRLS` attribute always bypass the row security system". Table owners bypass it too unless the table uses `FORCE ROW LEVEL SECURITY`.
- `set_config(setting_name, new_value, is_local)`: "If `is_local` is `true`, the new value will only apply during the current transaction."

```sql
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY; -- so the table owner is subject to it too

CREATE POLICY tenant_isolation ON invoices
    USING (tenant_id = current_setting('app.tenant_id')::uuid);
-- No separate WITH CHECK: the USING expression then also applies to inserted and updated rows.
```

```ts
// Set the tenant for this transaction only, then query inside the same transaction
const rows = await db.transaction(async (tx) => {
  await tx.execute(sql`select set_config('app.tenant_id', ${request.user.tenantId}, true)`)
  return tx.select().from(invoices).where(eq(invoices.id, request.params.id))
})
```

Pitfalls to check in review:

- **The application role bypasses RLS.** If the app connects as a superuser, as a `BYPASSRLS` role, or as the table owner without `FORCE`, the policy does nothing.
- **Session-scoped setting on a pooled connection.** `set_config(..., false)` (or plain `SET`) lasts for the session, so the next request that gets the same pooled connection inherits the previous tenant. Use `is_local = true` inside a transaction.
- **The tenant value is interpolated with `sql.raw`.** Bind it (`${tenantId}` in the `sql` template) as above; see section 1.
- **RLS replaces nothing.** Keep the application-level predicate; RLS is the second layer.

---

## Stack quirks

### Fastify
- Hooks are encapsulated: an auth hook covers only routes registered in the same plugin scope or below it ([Hooks](https://fastify.dev/docs/latest/Reference/Hooks/)).
- `request.body` is `undefined` in `onRequest`; authorization that depends on the body belongs in `preHandler` ([Hooks](https://fastify.dev/docs/latest/Reference/Hooks/)).
- In an async hook that replies early, send the reply and `return reply`, otherwise the lifecycle continues into the handler ([Hooks](https://fastify.dev/docs/latest/Reference/Hooks/)).
- `removeAdditional` only strips where the schema says `additionalProperties: false` ([Validation and Serialization](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/)).
- Setting Ajv's `allErrors: true` enables a DoS, per the docs: "When set to `true`, a DoS attack is possible" ([Validation and Serialization](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/)).
- Do not query the database inside validation: "Accessing databases during validation may lead to Denial of Service attacks" — do it in `preHandler` ([Validation and Serialization](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/)).

### Drizzle
- `sql.raw()` is the escape hatch; everything else in the `sql` template and the filter operators binds values ([Magic `sql` operator](https://orm.drizzle.team/docs/sql)).
- `db.select()` with no argument returns every column. Select explicit columns for anything returned to a client ([Select](https://orm.drizzle.team/docs/select)).
- Add `.limit()` to list queries; an unbounded select on attacker-influenced filters is a resource-exhaustion vector ([Select](https://orm.drizzle.team/docs/select)).

### PostgreSQL
- Row security is default-deny once enabled, but owners, superusers, and `BYPASSRLS` roles skip it ([Row Security Policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)).
- Connect the application with a least-privilege role that owns no tables.
