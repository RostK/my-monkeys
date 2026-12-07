---
name: security-examples
description: "Unsafe/safe code pairs and stack quirks for security review of Next.js App Router code: Server Actions, Route Handlers, Server and Client Components, environment variables in the client bundle. Fills the security-examples role. Use together with engineering-core:security, which holds the method, when reviewing or writing Next.js code that handles authentication, authorization, user input or secrets. Not for other stacks."
---

# Security examples — Next.js App Router

Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on conflict; this skill fills gaps.

Unsafe/safe code pairs for the Next.js App Router. This skill fills the `security-examples` role for frontend and full-stack Next.js code.

**The method is not here.** How to trace input, what each OWASP category means, how to rate
and report a finding: that is `engineering-core:security`. Load it first; this skill only shows
what its rules look like in this stack.

## Example files

Load only the file whose stack matches the code under review.

| File | Load when |
|------|-----------|
| [`examples/nextjs-app-router.md`](examples/nextjs-app-router.md) | The code uses the Next.js App Router: Server Actions, Route Handlers, Server/Client Components |

- **Partial match** (for example React without Next.js): use only the sections that apply (rendering untrusted HTML, client-exposed configuration).
- **No match**: load nothing from this skill and apply the method on its own. Do not borrow examples, APIs or quirks from this stack for code on another.

Sources for each file are in [`references.md`](references.md).
