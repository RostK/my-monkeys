# Security references for this stack

Documentation behind the example files of this skill. The stack-neutral sources (OWASP, ASVS,
CWE) are in `engineering-core:security`.

## Next.js App Router

Used by [`examples/nextjs-app-router.md`](examples/nextjs-app-router.md).

- **Data Security** (Server Actions reachable by direct POST, Data Access Layer, DTOs, tainting, `server-only`, allowed origins, audit list): https://nextjs.org/docs/app/guides/data-security
- **Authentication** (authorization in Server Actions and Route Handlers, layouts and Proxy are not an auth boundary): https://nextjs.org/docs/app/guides/authentication
- **Environment Variables** (`NEXT_PUBLIC_` inlining): https://nextjs.org/docs/app/guides/environment-variables
- **Server and Client Components** (`"use client"` module graph, props in the RSC Payload, environment poisoning): https://nextjs.org/docs/app/getting-started/server-and-client-components
- **`route.js` file convention** (Route Handlers, `context.params`): https://nextjs.org/docs/app/api-reference/file-conventions/route
- **Content Security Policy**: https://nextjs.org/docs/app/guides/content-security-policy
- **Security in Next.js (blog)**: https://nextjs.org/blog/security-nextjs-server-components-actions
- **React `dangerouslySetInnerHTML`**: https://react.dev/reference/react-dom/components/common#dangerously-setting-the-inner-html
