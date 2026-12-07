---
name: security-examples
description: "Unsafe/safe code pairs and stack quirks for security review of Node backend code: Fastify routes with Drizzle ORM and PostgreSQL, and, as a labelled secondary example, Express with MongoDB/Mongoose and hand-rolled JWT auth. Fills the security-examples role. Use together with engineering-core:security, which holds the method, when reviewing or writing backend code that handles authentication, authorization, user input, queries or secrets. Not for other stacks."
---

# Security examples — Node backend

Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on conflict; this skill fills gaps.

Unsafe/safe code pairs for Node backends. This skill fills the `security-examples` role for server code. Its primary example is the stack this pack's other skills cover (Fastify, Drizzle ORM, PostgreSQL). A second file covers Express + MongoDB + JWT: it is a **secondary example**, kept for diffs on that stack only, and nothing else in this pack is about that stack.

**The method is not here.** How to trace input, what each OWASP category means, how to rate
and report a finding: that is `engineering-core:security`. Load it first; this skill only shows
what its rules look like in this stack.

## Example files

Load only the file whose stack matches the code under review.

| File | Load when |
|------|-----------|
| [`examples/fastify-drizzle-postgres.md`](examples/fastify-drizzle-postgres.md) | The code uses Fastify routes, Drizzle ORM, or PostgreSQL. **Primary example.** |
| [`examples/express-mongodb-jwt.md`](examples/express-mongodb-jwt.md) | The code uses Express, MongoDB/Mongoose, or hand-rolled JWT auth (with a React client). **Secondary example: load it only for a diff on that stack.** |

- **Partial match** (for example Fastify with a different ORM): load the matching file and use only its relevant sections.
- **No match** (for example a Go or Python service): load nothing from this skill and apply the method on its own. Do not borrow examples, APIs or quirks from another stack's file.
- Never load the Express + MongoDB file for Fastify / Drizzle / PostgreSQL code, or the other way round.

Sources for each file are in [`references.md`](references.md).
