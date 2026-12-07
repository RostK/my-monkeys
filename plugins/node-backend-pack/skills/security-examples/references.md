# Security references for this stack

Documentation behind the example files of this skill. The stack-neutral sources (OWASP, ASVS,
CWE) are in `engineering-core:security`.

## Fastify + Drizzle ORM + PostgreSQL (primary)

Used by [`examples/fastify-drizzle-postgres.md`](examples/fastify-drizzle-postgres.md).

### Fastify
- **Validation and Serialization** (route schemas, Ajv defaults, response schemas, "treat schema definitions as application code"): https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/
- **Hooks** (`onRequest`, `preHandler`, replying from a hook, encapsulation): https://fastify.dev/docs/latest/Reference/Hooks/
- **Routes** (route options, route-level hooks): https://fastify.dev/docs/latest/Reference/Routes/
- **Type Providers** (schema libraries other than raw JSON Schema): https://fastify.dev/docs/latest/Reference/Type-Providers/

### Drizzle ORM
- **Magic `sql` operator** (parameter binding in the `sql` template, `sql.raw()`): https://orm.drizzle.team/docs/sql
- **Select** (filter operators are parameterized, partial select, `orderBy`, `limit`): https://orm.drizzle.team/docs/select
- **Delete** (`.where()`, `.returning()`): https://orm.drizzle.team/docs/delete
- **Transactions**: https://orm.drizzle.team/docs/transactions
- **Row-Level Security** (`pgTable.withRLS`, `pgPolicy`, roles): https://orm.drizzle.team/docs/rls

### PostgreSQL
- **Row Security Policies** (default-deny, `FORCE ROW LEVEL SECURITY`, `BYPASSRLS`, `USING` / `WITH CHECK`): https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- **Configuration Settings Functions** (`set_config`, `current_setting`): https://www.postgresql.org/docs/current/functions-admin.html

## Express + MongoDB + JWT, React + Vite client (secondary)

Used by [`examples/express-mongodb-jwt.md`](examples/express-mongodb-jwt.md).

### Express.js
- **Security best practices**: https://expressjs.com/en/advanced/best-practice-security.html
- **Helmet.js**: https://helmetjs.github.io/
- **express-rate-limit**: https://www.npmjs.com/package/express-rate-limit
- **CORS**: https://www.npmjs.com/package/cors

### MongoDB / Mongoose
- **Security checklist**: https://www.mongodb.com/docs/manual/administration/security-checklist/
- **Injection prevention**: https://www.mongodb.com/docs/manual/faq/fundamentals/#how-does-mongodb-address-sql-or-query-injection-
- **Mongoose validation**: https://mongoosejs.com/docs/validation.html

### JWT
- **RFC 7519**: https://datatracker.ietf.org/doc/html/rfc7519
- **JWT best practices (RFC 8725)**: https://datatracker.ietf.org/doc/html/rfc8725
- **jsonwebtoken npm**: https://www.npmjs.com/package/jsonwebtoken

### bcrypt
- **bcryptjs**: https://www.npmjs.com/package/bcryptjs

### React
- **Security**: https://react.dev/reference/react-dom/components/common#dangerously-setting-the-inner-html
- **DOMPurify**: https://github.com/cure53/DOMPurify

### Vite
- **Env variables and modes**: https://vite.dev/guide/env-and-mode.html
- **Security note**: All `VITE_` prefixed vars are exposed to client bundle
