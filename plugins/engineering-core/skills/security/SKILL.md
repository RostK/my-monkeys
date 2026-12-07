---
name: security
description: "Stack-neutral web application security method based on OWASP Top 10:2025. Use when reviewing code for vulnerabilities, implementing authentication or authorization, handling user input, building queries, working with file uploads, managing secrets, or building API endpoints. It holds the method only; unsafe/safe code pairs for a particular stack come from the skills that fill the security-examples role, loaded only when the stack matches."
---

# Security Best Practices — OWASP Top 10:2025

Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on conflict; this skill fills gaps.

A stack-neutral security method: how to trace input, what to look for per OWASP category, how to rate and report. Unsafe/safe code pairs for a particular stack are not in this skill: see [Stack examples](#stack-examples). See `checklists.md` for quick checklists and `references.md` for all sources.

---

## Core Philosophy — Confidence-Based Review

Before flagging any issue, **trace the data flow** and confirm the input source.

| Confidence | Criteria | Action |
|------------|----------|--------|
| **HIGH** | Vulnerable pattern + attacker-controlled input confirmed | **Report** with file, line, exploit, and fix |
| **MEDIUM** | Vulnerable pattern, input source unclear | **Note** for manual verification |
| **LOW** | Theoretical / best-practice deviation | **Do not report** — mention only if asked |

**Do NOT flag**: test files, dead code, server-controlled values (env vars, config constants), framework-mitigated patterns (auto-escaping templates, parameterized query builders), development-only code gated by an environment check.

> **Golden rule**: a request to a URL from server config = safe. A request to a URL taken from the request = vulnerable. Always ask: **"Can an attacker control this value?"**

---

## OWASP Top 10:2025

| # | Category | What to look for |
|---|----------|------------------|
| A01 | **Broken Access Control** | Entry points with no authentication, IDOR, missing ownership or tenant checks |
| A02 | **Security Misconfiguration** | Security headers off, CORS wildcard with credentials, stack traces in prod, secrets in client-exposed config |
| A03 | **Supply Chain Failures** | Compromised or typosquatted packages, unpinned versions, missing lockfile |
| A04 | **Cryptographic Failures** | Weak token-signing secret, fast or reversible password hashing, hardcoded secrets |
| A05 | **Injection** | Query injection (SQL/NoSQL), XSS, command injection |
| A06 | **Insecure Design** | Missing rate limiting, no threat model |
| A07 | **Authentication Failures** | Tokens decoded but not verified, brute force, user enumeration |
| A08 | **Integrity Failures** | Mass assignment from the request body, unvalidated uploads |
| A09 | **Logging Failures** | Credentials in logs, missing auth event audit trail |
| A10 | **Exceptional Conditions** | Fail-open auth, stack trace leaks, unhandled async errors |

---

## A01 — Broken Access Control

- **Deny by default** — every entry point is protected unless explicitly public
- Enumerate **every** entry point: HTTP routes, RPC procedures, server-side functions callable from the client, webhooks, background-job triggers. Anything reachable over the network is a public endpoint, whatever the UI shows
- Apply authentication as a **barrier** (one hook, middleware, or wrapper covering a whole group) rather than per-handler, so a new handler cannot forget it
- **Always check ownership** on read/update/delete — being authenticated does not mean authorized for every resource. Compare the resource's owner to the caller's identity **from the verified session**, never from the request body or URL
- **Multi-tenant data**: every query carries the tenant key from the session. A lookup by ID alone is an IDOR
- Client-side route guards and hidden UI are UX only — **the server must enforce all access control**
- Test both horizontal (user A → user B's data) and vertical (user → admin operations) escalation

---

## A02 — Security Misconfiguration

- **Security headers**: enable the framework's standard header set (CSP, HSTS, `X-Content-Type-Options`, frame protection). If CSP is off, restrict `script-src` to `'self'` at minimum
- **CORS**: explicit origin allowlist. Never a wildcard or reflected origin together with credentials
- **Error responses**: generic message in production; stack traces only in development
- **Client-exposed config**: build tools inline some environment variables into the browser bundle (by prefix or by explicit exposure). Anything in the client bundle is public — never put secrets there
- **Datastore**: require authentication and TLS in production, never expose the database port to the internet, set connection timeouts
- **Defaults**: change seed credentials, disable debug tooling in production

---

## A03 — Supply Chain Failures

- Run the package manager's audit before every release. Always commit the lockfile.
- Pin exact versions for security-sensitive packages
- Before adding a dependency: check CVEs, maintenance activity (< 6 months), adoption, scope of access (network/fs/env)
- Watch for typosquatting (a name one character away from a popular package)
- Build plugins and install scripts run with full access to the build machine — use only well-known publishers

---

## A04 — Cryptographic Failures

- **Passwords**: a slow, salted password hash. Preferred: Argon2id; scrypt where Argon2id is not available; bcrypt (cost >= 10) only where neither is, and it reads only the first 72 bytes of a password. PBKDF2 only where FIPS-140 requires it. Never MD5, SHA-1/256, or plain text
- **Token-signing secret**: minimum 256-bit (32 bytes), cryptographically random, from the environment or a secret manager
- **Signing**: pin the algorithm explicitly and set an expiry. Never accept the `none` algorithm or let the token choose its own algorithm
- **Verification**: always verify the signature. A decode-only call does not check it
- **Token payload**: never store sensitive data in a signed-but-unencrypted token (it is encoded, not encrypted)
- **Transit**: HTTPS in production, `Strict-Transport-Security` header
- **At rest**: encrypt sensitive fields if storing PII. Never store raw credentials

---

## A05 — Injection

### Query injection (SQL/NoSQL)
- **Separate code from data**: values reach the datastore as bound parameters (prepared statements, the query builder's parameter binding), never by string concatenation or interpolation into query text
- **Find the raw escape hatch**: every query library has one (a "raw" or "unsafe" function, plain string queries). Any attacker-controlled value reaching it is injection. Review each use
- **Identifiers cannot be bound**: table names, column names, and sort direction are not parameters. Map user input to a fixed allowlist of identifiers; never pass it through
- **Structured input is also an injection vector**: where a query is built from objects (document stores, JSON filters), an attacker who sends an object instead of a string can inject operators. Validate types with a schema before the value reaches the query
- Never put user input into a server-side-evaluated expression (stored JavaScript, dynamic SQL in a function)
- Escape user input before using it in a pattern match (regex, `LIKE` wildcards)

### Cross-Site Scripting (XSS)
- Rely on the templating layer's auto-escaping — that is the default safety net
- **Never** render raw HTML from user or AI content without a sanitizer (allowlist of tags/attributes)
- Validate URLs before `href`/`src` — reject `javascript:`, allow only `http:`/`https:`
- User-authored and AI-generated content are high-risk for stored XSS — sanitize on input AND output
- Set CSP headers to mitigate any XSS that slips through

### Command Injection
- Never run a shell command built from user input
- Use the process API that takes an argument array and does not invoke a shell

---

## A06 — Insecure Design

**Rate limiting strategy** (starting points; tune to the product):

| Endpoint | Limit | Window |
|----------|-------|--------|
| Login | 5 req | 15 min |
| User-generated content | 5 req | 1 min |
| AI generation | 3 req | 1 min |
| File upload | 10 req | 1 min |
| General API | 100 req | 1 min |

- **AI content generation**: sanitize AI output before storing (XSS risk), validate prompt length, set request timeouts, never expose provider API keys to the client, log prompts for audit
- **User-generated content**: rate limit + sanitize + moderation

---

## A07 — Authentication Failures

- **Login**: look up the active user, compare with the password-hash library's constant-time compare, return a generic "Invalid credentials" for both unknown user and wrong password (prevents enumeration)
- **Session/token claims**: minimum viable — an identifier and what authorization needs. No PII
- **Cookie-held sessions**: the cookie is `HttpOnly`, `Secure` and `SameSite=Lax` or `Strict`. A cookie is sent automatically, so every state-changing request also needs a CSRF defence (an `Origin` check or a CSRF token). A token sent in the `Authorization` header is not sent automatically and does not need one
- **Auth barrier must be fail-closed**: the request continues only after successful verification. An error branch that does not stop the request is a fail-open vulnerability
- **Rate limit login** (see A06)
- **Password storage**: hash only when the password changes; never return the hash in any response
- Consider account lockout, progressive delays, CAPTCHA after N failures

---

## A08 — Software and Data Integrity

- **Mass assignment prevention**: accept only an explicit set of fields from the request — never pass the request body straight to a create/update (an attacker can set `role: 'admin'`)
- **Schema-first input**: declare the shape of every input (types, required, lengths, enums) and reject or strip everything else before the handler runs
- **File upload integrity**: MIME type allowlist; check magic bytes for high-security cases. MIME types can be spoofed
- **CSP**: restrict `script-src`, `frame-ancestors 'none'`, `object-src 'none'`

---

## A09 — Logging and Alerting

**Log these**: login success/failure, token rejection, admin actions, file uploads, rate limit hits, 5xx errors, 403 denials
**Never log**: passwords, session or access tokens, API keys, credit cards, SSNs

- Redact sensitive fields (`password`, `token`, `secret`, `authorization`) before logging — replace with `***`
- Use structured JSON logging for production (searchable, integrates with aggregation)
- Log auth events with user ID, IP, timestamp, and action

---

## A10 — Exceptional Conditions

- **Fail-closed**: errors must deny access, not grant it. An error path must end the request before any "continue" call
- **Global error handler**: one place that converts unhandled errors into a generic production response
- **Async errors**: make sure rejected promises in handlers reach the error handler (framework support or a wrapper) rather than crashing or hanging the request
- **Datastore connection**: set a connection timeout and fail startup on connection failure
- **Not found**: a catch-all for unmatched routes

---

## File Upload Security

- **MIME allowlist**: for example `['image/jpeg', 'image/png', 'image/gif', 'image/webp']` — allowlist, not blocklist
- **Size limit**: enforce in the upload parser (for example 5MB)
- **Filename**: server-generated — never user-provided
- **Path traversal**: strip directory components from any client-supplied name. Resolve the final path and confirm it starts with the upload directory before reading or deleting
- **Cleanup**: delete the uploaded file when its resource is deleted, with the same path check
- **Serving**: no directory listing; serve from a separate origin or with a restrictive content-type policy

---

## Secret Detection

Scan for these patterns in all code and config:

| Type | Pattern |
|------|---------|
| AWS Key | `AKIA[0-9A-Z]{16}` |
| Google API | `AIza[0-9A-Za-z_-]{35}` |
| Generic secret | `(secret\|key\|token\|password)\s*[:=]\s*['"][^'"]{8,}` |
| Database URI with credentials | `[a-z][a-z0-9+]*://[^:/\s]+:[^@\s]+@` |
| Private Key | `-----BEGIN .* PRIVATE KEY-----` |
| GitHub Token | `gh[ps]_[A-Za-z0-9]{36,}` |
| npm Token | `npm_[A-Za-z0-9]{36}` |
| Slack Token | `xox[bpsa]-[0-9a-zA-Z-]+` |

**Never commit**: `.env`, `.env.local`, `.env.production`, `logs/`, `uploads/`

---

## Agentic AI Security (OWASP 2026)

Relevant to any feature that calls an LLM or runs an agent:

- **ASI01 Goal Hijacking**: sanitize prompt input, set max length, strip control characters
- **ASI02 Tool Misuse**: the AI should not have access to system tools without explicit scoping
- **ASI03 Identity Abuse**: API keys server-side only, short-lived if possible
- **ASI05 Code Execution**: never execute AI-generated code without review
- **ASI09 Trust Exploitation**: label AI-generated content, validate before storing
- Sanitize AI output before storing — it could contain XSS, malicious links, or script tags

---

## Stack examples

This skill is the method and names no framework. Unsafe/safe code pairs and stack quirks are
shipped by the convention packs, in the skills that fill the **`security-examples`** role
(`engineering-core:roles` defines the roles; the orchestrating skill's brief, or the resolver's
output, names the skills that fill them in this project).

- **Load only the examples whose stack matches the code under review.** Each such skill says
  which stack each of its example files is for. Never load an example for a stack the code
  does not use.
- **Partial match** (for example the same framework with a different ORM): load the matching
  example and use only its relevant sections.
- **No match, or the role is unfilled** (no pack for this stack is installed): load none. Apply
  the method in this file on its own, say "no skill for role `security-examples`" in your
  output, and do not borrow examples, APIs, or quirks from another stack.

---

## Security Review Process

1. **Detect context** — API endpoint, auth logic, datastore query, file handling, frontend, config, or dependency change
2. **Load relevant rules** — only the OWASP categories that apply to this context, and only the matching [stack examples](#stack-examples), if any
3. **Trace data flow** — where does the input come from? Is it attacker-controlled?
4. **Check upstream controls** — hooks or middleware, framework defaults, validation already applied?
5. **Verify exploitability** — can an attacker actually reach and control this?
6. **Report HIGH confidence only** — include file, line, exploit scenario, specific fix

---

## Severity Classification

| Severity | Criteria | Examples |
|----------|----------|----------|
| **CRITICAL** | Direct exploit, no auth required | Query injection auth bypass, hardcoded prod secrets, missing auth on admin endpoint, RCE |
| **HIGH** | Exploitable with conditions | Stored XSS in user content, IDOR on delete, token signed with a weak secret, passwords in logs |
| **MEDIUM** | Specific conditions, limited impact | Missing rate limiter, CORS misconfiguration, verbose prod errors, missing input validation |
| **LOW** | Defense-in-depth | Low password-hash cost, missing security event logging, guessable sequential IDs exposed |

---

## ASVS 5.0 Quick Reference

**Level 1 (All Apps)**: passwords of 8+ characters (15+ strongly recommended) with no composition rules, check against a common-password list, login rate limiting, 128+ bit session entropy, HTTPS, server-side validation, generic error messages

**Level 2 (Sensitive)**: + breached-password check, passwords of 64+ characters accepted, MFA for sensitive ops, crypto key management, comprehensive security logging, schema-based input validation, CSRF protection

**Level 3 (Critical)**: + HSM key storage, documented threat model, anomaly detection, penetration testing, supply chain verification
