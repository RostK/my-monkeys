# Security Checklists — Quick Reference

Compact, stack-neutral checklists for common security scenarios. Use these for self-review before committing or creating a PR. Items that apply to one stack only carry a tag such as *(express-mongodb-jwt)*, naming the file under `examples/` they belong to; skip them on other stacks.

---

## Pre-Commit Security Self-Review

Run through this before every commit that touches server code, auth logic, or user input handling.

- [ ] No hardcoded secrets, passwords, or API keys in code
- [ ] No `.env` files staged for commit
- [ ] User input is validated server-side (not just client-side)
- [ ] Database queries bind values as parameters (no string-built queries, no user input in a raw-query escape hatch, no operator objects from the request)
- [ ] Error responses don't leak stack traces or internal paths
- [ ] Authentication is enforced on every protected entry point (routes, handlers, server-side functions callable from the client)
- [ ] File uploads have MIME type validation, size limits, and safe naming
- [ ] No raw HTML rendering of user or AI content without a sanitizer (in React: `dangerouslySetInnerHTML` without DOMPurify)
- [ ] No dynamic code evaluation or shell execution with user input (`eval()`, `Function()`, `exec()`)
- [ ] Sensitive data is redacted in log output

---

## New API Endpoint Checklist

When adding a new route, handler, RPC procedure, or server-side function callable from the client.

### Authentication & Authorization
- [ ] Endpoint is behind the authentication barrier (if not public)
- [ ] Role check applied if endpoint is admin-only, using the role from the verified session
- [ ] Resource ownership verified for read/update/delete operations (IDOR prevention)
- [ ] Multi-tenant data: every query carries the tenant key from the session, never from the request
- [ ] Rate limiter applied (especially for login, comments, generation, uploads)

### Input Validation
- [ ] All expected fields validated (required, type, length, format)
- [ ] Validation runs BEFORE the handler logic (schema on the route, or a parse as the first step)
- [ ] Input types enforced by the schema or explicitly cast; an object where a string is expected is rejected
- [ ] Only expected fields taken from the request body (no spreading the body into a create/update)
- [ ] Query and path parameters validated before use in datastore queries
- [ ] Sort columns, sort direction, and other identifiers mapped through an allowlist

### Error Handling
- [ ] Async errors in the handler reach the global error handler (framework support, a wrapper, or try-catch)
- [ ] Specific error codes returned (400, 401, 403, 404, 500)
- [ ] Error messages are generic in production (no internal details)
- [ ] Resource not found returns 404 (not 500)
- [ ] Unique-constraint / duplicate-key errors handled gracefully (no raw database error in the response)

### Response Security
- [ ] Response only includes fields the user should see
- [ ] Password hash never included in response (explicit column selection or a response schema/DTO)
- [ ] Internal IDs not leaked if not needed by client
- [ ] Timestamps and metadata appropriate for the user's role

---

## New Dependency Checklist

Before adding a package to the project's manifest. Commands are shown for npm; use your package manager's equivalent.

- [ ] **Need check**: Can this be done with the platform's built-in APIs or existing dependencies?
- [ ] **Audit**: `npm audit` shows no known vulnerabilities for this package
- [ ] **Maintenance**: Last commit within 6 months, responsive to issues
- [ ] **Popularity**: Reasonable download count (>10K weekly for production deps)
- [ ] **Scope**: Package only accesses what it needs (no unnecessary network/fs/env access)
- [ ] **Name**: Package name is correct (not a typosquat, one character away from a popular package)
- [ ] **License**: Compatible license (MIT, Apache 2.0, BSD — avoid GPL for proprietary code)
- [ ] **Size**: Bundle size reasonable for what it does (check bundlephobia.com)
- [ ] **Lock file**: Lockfile updated and committed after install

---

## File Upload Checklist

When implementing or modifying file upload functionality.

### Configuration
- [ ] MIME type allowlist (whitelist, not blacklist)
- [ ] File size limit set (e.g., 5MB)
- [ ] Single file limit per request (`files: 1`)
- [ ] Upload directory exists and has correct permissions
- [ ] Upload directory is NOT in the source tree (or is gitignored)

### Naming & Storage
- [ ] Filename generated server-side (timestamp + random, not user-provided)
- [ ] File extension chosen by the server from the validated type, never taken from the original filename
- [ ] No path traversal possible (`../` in filename)
- [ ] Upload directory path resolved and validated before operations

### Cleanup
- [ ] Uploaded file deleted when associated resource is deleted
- [ ] File deletion validates path is within upload directory
- [ ] Failed uploads are cleaned up (upload parser's error path)
- [ ] Old files replaced when resource is updated

### Serving
- [ ] Static file serving has an explicit cross-origin resource policy
- [ ] No directory listing enabled for upload directory
- [ ] Appropriate cache headers set for uploaded files

---

## Authentication Flow Checklist

When modifying login, registration, or token handling.

### Login
- [ ] User looked up with an "active account" check
- [ ] Password compared with the hash library's compare function (not in the database query)
- [ ] Generic error message for both "user not found" and "wrong password"
- [ ] Rate limiting applied to the login endpoint
- [ ] Session or token issued with a secret from the environment, an explicit algorithm, and an expiry
- [ ] Session/token payload contains only necessary claims (no PII, no secrets)
- [ ] Password hash never included in response

### Session / Token Verification (auth barrier)
- [ ] Credential read from one well-defined place (an `HttpOnly` cookie or the `Authorization: Bearer <token>` header)
- [ ] If the credential is a cookie: it is `HttpOnly`, `Secure` and `SameSite=Lax` or `Strict`, and state-changing requests have a CSRF defence (an `Origin` check or a CSRF token)
- [ ] Signature verified, not just decoded *(express-mongodb-jwt: `jwt.verify()`, NOT `jwt.decode()`)*
- [ ] Expired token returns 401 with "Token expired" message
- [ ] Invalid token returns 401 with "Invalid token" message
- [ ] Fail-closed: the request continues only after successful verification
- [ ] Verified identity attached to the request context; handlers never re-read identity from the body or URL

### Password Storage
- [ ] Argon2id; scrypt if it is not available; bcrypt with cost >= 10 only if neither is
- [ ] Password hashed in one place, only when it changes *(express-mongodb-jwt: Mongoose pre-save hook)*
- [ ] Password hash stripped from all responses *(express-mongodb-jwt: `toJSON` on the User model)*
- [ ] Password has a minimum-length validation (8 at least, 15 recommended) and no composition rules

---

## Deployment Security Checklist

Before deploying to production.

### Environment
- [ ] Production mode is set (on Node.js: `NODE_ENV=production`)
- [ ] All secrets in environment variables (not in code)
- [ ] Default seed credentials changed or removed
- [ ] Debug/development tooling disabled
- [ ] No secret in a client-exposed variable (build-time public prefix such as `NEXT_PUBLIC_` or `VITE_`)
- [ ] `.env.example` doesn't contain real secrets

### HTTP Security
- [ ] Security headers enabled (CSP, HSTS, `X-Content-Type-Options`, frame protection) via the framework's header plugin
- [ ] CORS configured with explicit production origin (not wildcard)
- [ ] HTTPS enforced (TLS termination at load balancer or reverse proxy)
- [ ] Rate limiting active on all API routes
- [ ] Body parser size limit set (e.g., 10MB)
- [ ] Proxy trust configured correctly if behind a reverse proxy (so rate limiting sees the real client IP)

### Database
- [ ] Database authentication enabled
- [ ] Database TLS enabled for connections
- [ ] Database port not exposed to internet
- [ ] Application connects with a least-privilege role (not a superuser or schema owner)
- [ ] Connection string in environment variable
- [ ] Connection timeout configured

### Error Handling
- [ ] Global error handler active
- [ ] Stack traces hidden in production responses
- [ ] 404 handler for unmatched routes
- [ ] Async errors from all handlers reach the global error handler
- [ ] Process exit on critical failures (DB connection loss)

### Logging & Monitoring
- [ ] Request logging active with sensitive data redaction
- [ ] Error logging captures context (method, URL, IP, userId)
- [ ] Log files stored securely (not publicly accessible)
- [ ] Log rotation configured to prevent disk exhaustion
- [ ] Auth events logged (login success, failure, token rejection)

### Dependencies
- [ ] Dependency audit (`npm audit` or equivalent) passes with no critical/high vulnerabilities
- [ ] Lockfile committed and up to date
- [ ] No unnecessary dev dependencies in production

---

## Security Incident Response Checklist

If a security vulnerability is discovered in production.

### Immediate (0-1 hours)
- [ ] Assess severity and scope of the vulnerability
- [ ] Determine if it's actively being exploited (check logs)
- [ ] If credentials exposed: rotate all affected secrets immediately
- [ ] If data breach: identify affected records and users
- [ ] Create a private issue/ticket to track the incident

### Short-term (1-24 hours)
- [ ] Develop and test a fix
- [ ] Deploy the fix to production
- [ ] Verify the fix resolves the vulnerability
- [ ] Review logs for any exploitation attempts
- [ ] If user data affected: prepare notification plan

### Follow-up (1-7 days)
- [ ] Conduct root cause analysis
- [ ] Add automated test that would catch this vulnerability
- [ ] Update security checklists if a gap was found
- [ ] Review similar code for the same vulnerability pattern
- [ ] Document lessons learned

---

*Use these checklists as living documents. Update them as new patterns emerge or the stack evolves.*
