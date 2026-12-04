# Security Code Examples — Next.js App Router

**Load when** the code under review uses the Next.js App Router: Server Actions (`"use server"`), Route Handlers (`route.ts`), Server and Client Components. For any other stack, do not borrow these examples; apply the method in [`../SKILL.md`](../SKILL.md) on its own.

Each section shows a vulnerable pattern and its secure replacement, and cites the official doc the claim rests on. Names such as `getSession`, `@/lib/session`, and the `@/data/*` functions are application code used for illustration, not Next.js APIs. Validation snippets use Zod 4.

---

## 1. Server Actions are public endpoints — authenticate and authorize inside each one

**Docs:** [Next.js — Data Security](https://nextjs.org/docs/app/guides/data-security) ("Built-in Server Actions Security features", "Authentication and authorization"), [Next.js — Authentication](https://nextjs.org/docs/app/guides/authentication) ("Server Actions").

What the docs establish:

- "By default, when a Server Action is created and exported, it is reachable via a direct POST request, not just through your application's UI." It can be called externally even if nothing in your code imports it.
- Unguessable action IDs and dead-code elimination reduce exposure, but "you should still treat Server Actions as reachable via direct POST requests and verify authentication and authorization inside each one."
- "A page-level authentication check does not extend to the Server Actions defined within it."
- "Treat Server Actions with the same security considerations as public-facing API endpoints".

### UNSAFE — the page checks the session, the action does not

```tsx
// app/admin/page.tsx
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/session'
import { deleteUser } from './actions'

export default async function AdminPage() {
  const session = await getSession()
  if (session?.role !== 'admin') redirect('/login') // guards the UI only

  return (
    <form action={deleteUser}>
      <input name="userId" />
      <button>Delete user</button>
    </form>
  )
}
```

```ts
// app/admin/actions.ts
'use server'

import { removeUser } from '@/data/users'

export async function deleteUser(formData: FormData) {
  // No session check: anyone who can POST to this action deletes any user
  await removeUser(formData.get('userId') as string)
}
```

### SAFE — authenticate, then authorize, inside the action

```ts
// app/admin/actions.ts
'use server'

import { getSession } from '@/lib/session'
import { removeUser } from '@/data/users'

export async function deleteUser(formData: FormData) {
  const session = await getSession()
  if (!session) throw new Error('Unauthorized')            // authentication
  if (session.role !== 'admin') throw new Error('Forbidden') // authorization

  await removeUser(String(formData.get('userId')))
}
```

For per-resource actions, authorization means ownership (IDOR), not just "is signed in":

```ts
// app/posts/actions.ts
'use server'

import { getSession } from '@/lib/session'
import { getPostOwnerId, removePost } from '@/data/posts'

export async function deletePost(postId: string) {
  const session = await getSession()
  if (!session) throw new Error('Unauthorized')

  // UNSAFE variant stops here and deletes: any signed-in user deletes any post.
  const ownerId = await getPostOwnerId(postId)
  if (ownerId !== session.userId) throw new Error('Forbidden')

  await removePost(postId)
}
```

**Why it works:** the action is its own entry point, so it carries its own check. The page-level redirect only decides which UI renders.

**Review rule:** list every exported function in every `"use server"` file, and every inline `'use server'` function. Each one needs a session check and, where it touches a specific resource, an ownership or role check — or a call into a data layer that does both (the docs' "Data Access Layer for mutations" pattern). A `return null` in a layout or parent component does not protect the actions beneath it.

---

## 2. Server Actions — validate arguments and control return values

**Docs:** [Next.js — Data Security](https://nextjs.org/docs/app/guides/data-security) ("Validating client input", "Controlling return values", "Auditing"), [Next.js — Authentication](https://nextjs.org/docs/app/guides/authentication) ("Validate form fields on the server").

What the docs establish:

- "You should always validate input from client, as they can be easily modified. For example, form data, URL parameters, headers, and searchParams".
- "Server Action return values are serialized and sent to the client. Only return what the UI needs, not raw database records."

TypeScript types on an action's parameters are not enforced at runtime: the caller controls the arguments of the POST.

### UNSAFE — typed arguments trusted, full record returned

```ts
// app/profile/actions.ts
'use server'

import { getSession } from '@/lib/session'
import { updateUserRecord } from '@/data/users'

type ProfileInput = { name: string; bio: string }

export async function updateProfile(input: ProfileInput) {
  const session = await getSession()
  if (!session) throw new Error('Unauthorized')

  // `input` is whatever the client sent: { name, bio, role: 'admin', ... }
  // and the return value ships the whole row (password hash included) to the browser
  return updateUserRecord(session.userId, input)
}
```

### SAFE — parse with a strict schema, return a minimal result

```ts
// app/profile/actions.ts
'use server'

import * as z from 'zod'
import { getSession } from '@/lib/session'
import { updateUserRecord } from '@/data/users'

const ProfileInput = z.strictObject({
  name: z.string().trim().min(1, { error: 'Name is required.' }).max(100),
  bio: z.string().max(500),
  contactEmail: z.email({ error: 'Enter a valid email.' }).optional(),
})

export async function updateProfile(input: unknown) {
  const session = await getSession()
  if (!session) throw new Error('Unauthorized')

  const parsed = ProfileInput.safeParse(input)
  if (!parsed.success) {
    return { ok: false as const, errors: z.flattenError(parsed.error).fieldErrors }
  }

  // The user id comes from the session, never from the input
  await updateUserRecord(session.userId, parsed.data)
  return { ok: true as const }
}
```

**Why it works:** the parameter is typed `unknown`, so nothing can be used before it is parsed. `z.strictObject` rejects undeclared keys such as `role`. The return value is a small result object, not a database row.

**Review rules:**

- An action parameter with a TypeScript type but no runtime parse is unvalidated input.
- IDs passed to actions (`postId`, `userId`) are attacker-chosen: validate the format (for example `z.uuid()`) *and* authorize against the session (section 1).
- The same applies to `searchParams`, dynamic route `params`, headers, and cookies read in pages and layouts. The docs' example of trusting `searchParams.isAdmin` is the pattern to flag.
- A hidden form field is still client input.

---

## 3. Route Handler authorization

**Docs:** [Next.js — Authentication](https://nextjs.org/docs/app/guides/authentication) ("Route Handlers", "Optimistic checks with Proxy"), [Next.js — `route.js`](https://nextjs.org/docs/app/api-reference/file-conventions/route) (`context.params`), [Next.js — Data Security](https://nextjs.org/docs/app/guides/data-security) ("Auditing").

What the docs establish:

- "Treat Route Handlers with the same security considerations as public-facing API endpoints, and verify if the user is allowed to access the Route Handler."
- Proxy "should not be your only line of defense in protecting your data".
- `context.params` is "a promise that resolves to an object containing the dynamic route parameters".

### UNSAFE — no check in the handler; relies on a proxy or on the UI

```ts
// app/api/invoices/[id]/route.ts
import { getInvoiceById } from '@/data/invoices'

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  // "The dashboard is behind login" does not protect this URL.
  // A proxy matcher that excludes /api (as the docs' own example matcher does) never runs here.
  const invoice = await getInvoiceById(id)
  return Response.json(invoice) // any invoice, every column
}
```

### SAFE — session, ownership, and a minimal response in the handler

```ts
// app/api/invoices/[id]/route.ts
import * as z from 'zod'
import { getSession } from '@/lib/session'
import { getInvoiceForUser } from '@/data/invoices'

const Params = z.strictObject({ id: z.uuid() })

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session) return new Response(null, { status: 401 })

  const parsed = Params.safeParse(await params)
  if (!parsed.success) return new Response(null, { status: 400 })

  // The data function scopes the query to the caller and returns only client-safe fields
  const invoice = await getInvoiceForUser(parsed.data.id, session.userId)
  if (!invoice) return new Response(null, { status: 404 })

  return Response.json(invoice)
}
```

**Why it works:** the handler authenticates and authorizes on its own, so it stays protected whatever the proxy matcher covers. "Not found" and "not yours" return the same 404.

**Review rule:** every exported method (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`) in every `route.ts` needs its own check; a check in `GET` does not cover `DELETE` in the same file. Folders with brackets are user input. The docs single out `proxy.ts` and `route.ts` as files that "have a lot of power" and deserve extra audit time.

---

## 4. Secrets reaching a `"use client"` graph or `NEXT_PUBLIC_*`

**Docs:** [Next.js — Environment Variables](https://nextjs.org/docs/app/guides/environment-variables) ("Bundling Environment Variables for the Browser"), [Next.js — Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) ("Using Client Components", "Preventing environment poisoning"), [Next.js — Data Security](https://nextjs.org/docs/app/guides/data-security) ("Preventing client-side execution of server-only code").

What the docs establish:

- A `NEXT_PUBLIC_` variable is inlined at build time: "It will be inlined into any JavaScript sent to the browser."
- "Once a file is marked with `"use client"`, all of its imports and the components it directly renders are included in the client bundle."
- Unprefixed variables are not shipped: "If variables are not prefixed, Next.js replaces them with an empty string." The surrounding code still ships.
- Importing a module marked `import 'server-only'` into a Client Component is "a build-time error".

### UNSAFE — a secret given the public prefix

```txt
# .env
NEXT_PUBLIC_PAYMENTS_SECRET_KEY=sk_live_...   # inlined into every browser bundle
```

```tsx
// app/ui/checkout-button.tsx
'use client'

export function CheckoutButton() {
  async function pay() {
    await fetch('https://api.payments.example/charges', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.NEXT_PUBLIC_PAYMENTS_SECRET_KEY}` },
    })
  }
  return <button onClick={pay}>Pay</button>
}
```

### UNSAFE — a server module pulled into the client graph

```ts
// lib/payments.ts — no server-only marker
const WEBHOOK_SIGNING_SECRET = 'whsec_...' // hardcoded: ships with the module

export async function createCharge(amount: number) {
  return fetch('https://api.payments.example/charges', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.PAYMENTS_SECRET_KEY}` },
    body: JSON.stringify({ amount }),
  })
}
```

```tsx
// app/ui/checkout-button.tsx
'use client'

import { createCharge } from '@/lib/payments' // the whole module joins the client bundle

export function CheckoutButton() {
  return <button onClick={() => createCharge(1000)}>Pay</button>
}
```

`process.env.PAYMENTS_SECRET_KEY` becomes an empty string in the browser, so the call fails, but the hardcoded constant and the internal logic are now public — and the usual "fix" is to rename the variable to `NEXT_PUBLIC_…`, which leaks the key.

### SAFE — keep the secret behind a server entry point and mark the module

```ts
// lib/payments.ts
import 'server-only' // importing this from a Client Component fails the build

export async function createCharge(amount: number) {
  return fetch('https://api.payments.example/charges', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.PAYMENTS_SECRET_KEY}` },
    body: JSON.stringify({ amount }),
  })
}
```

```ts
// app/checkout/actions.ts
'use server'

import { getSession } from '@/lib/session'
import { createCharge } from '@/lib/payments'
import { getCartTotal } from '@/data/cart'

export async function checkout() {
  const session = await getSession()
  if (!session) throw new Error('Unauthorized')

  // The amount is computed on the server, not taken from the client
  const res = await createCharge(await getCartTotal(session.userId))
  return { ok: res.ok }
}
```

```tsx
// app/ui/checkout-button.tsx
'use client'

import { checkout } from '@/app/checkout/actions'

export function CheckoutButton() {
  return <button onClick={() => checkout()}>Pay</button>
}
```

**Why it works:** the secret is read only in a module that cannot be bundled for the browser, and the client reaches it only through an action that authenticates.

**Review rules:**

- Grep `.env*` and the code for `NEXT_PUBLIC_`. Each one must be a value you would publish: an analytics ID, a public site URL, a publishable key. A name containing `SECRET`, `PRIVATE`, `TOKEN`, or a provider's secret-key prefix is a HIGH-confidence finding.
- For each `"use client"` file, follow its imports. Database clients, modules that read `process.env`, and modules with hardcoded credentials must not be reachable.
- Modules that touch secrets or the database should start with `import 'server-only'`.

---

## 5. RSC props leaking server data to the client

**Docs:** [Next.js — Data Security](https://nextjs.org/docs/app/guides/data-security) ("Component-level data access", "Data Access Layer", "Tainting"), [Next.js — Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) ("Passing data from Server to Client Components").

What the docs establish:

- "Props are serialized into the RSC Payload, which is inlined in the page's HTML on the initial load and fetched on client-side navigations."
- "Pass Client Components only the fields they use … instead of the whole `post` object."
- Tainting (`experimental_taintObjectReference`, `experimental_taintUniqueValue`, enabled with `experimental.taint`) is "an additional layer of protection"; you should still filter data before it reaches the render context.

A prop the client component never renders is still in the page source.

### UNSAFE — the whole database row crosses the boundary

```tsx
// app/users/[slug]/page.tsx
import { getUserRowBySlug } from '@/data/users'
import { ProfileCard } from '@/app/ui/profile-card'

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const user = await getUserRowBySlug(slug) // { name, email, passwordHash, stripeCustomerId, ... }

  // EXPOSED: every field of `user` is serialized into the RSC Payload
  return <ProfileCard user={user} />
}
```

```tsx
// app/ui/profile-card.tsx
'use client'

// Too broad: accepts the full row, so callers pass the full row
export function ProfileCard({ user }: { user: UserRow }) {
  return <h1>{user.name}</h1>
}
```

### SAFE — a server-only data function returns a DTO; the prop type is narrow

```ts
// data/users.ts
import 'server-only'

import { getSession } from '@/lib/session'
import { findUserBySlug } from '@/data/db'

export type PublicProfile = { name: string; avatarUrl: string | null }

export async function getPublicProfile(slug: string): Promise<PublicProfile | null> {
  const session = await getSession()
  const user = await findUserBySlug(slug)
  if (!user) return null
  // Authorization is decided here, next to the data, with the session in hand.
  // This profile is public unless its owner made it private.
  if (user.isPrivate && session?.userId !== user.id) return null

  // Return only the fields the UI needs
  return { name: user.name, avatarUrl: user.avatarUrl }
}
```

```tsx
// app/users/[slug]/page.tsx
import { notFound } from 'next/navigation'
import { getPublicProfile } from '@/data/users'
import { ProfileCard } from '@/app/ui/profile-card'

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const profile = await getPublicProfile(slug)
  if (!profile) notFound()

  return <ProfileCard profile={profile} />
}
```

```tsx
// app/ui/profile-card.tsx
'use client'

import type { PublicProfile } from '@/data/users'

export function ProfileCard({ profile }: { profile: PublicProfile }) {
  return <h1>{profile.name}</h1>
}
```

**Why it works:** the full row never leaves the data module, so there is nothing sensitive to pass by accident. The narrow prop type makes passing a full row a type error.

**Review rules:**

- For each `"use client"` component, read its props type. A prop typed as a database row, an ORM model, or `any` is a finding when the row has sensitive columns.
- Check what Server Components pass through context providers and what Server Actions return; both are serialized to the client too (section 2).
- A layout that hides a segment does not stop it from rendering or "from appearing in the RSC Payload" ([Authentication — Layouts and auth checks](https://nextjs.org/docs/app/guides/authentication)). Put the check next to the data.

---

## Stack quirks

- **Layouts are not an auth boundary.** They "don't re-render on navigation, meaning the user session won't be checked on every route change" ([Authentication](https://nextjs.org/docs/app/guides/authentication)).
- **Proxy checks are optimistic.** Good for redirects; not a substitute for checks in actions, handlers, and the data layer ([Authentication](https://nextjs.org/docs/app/guides/authentication)). The file convention is `proxy.ts` in current docs; older projects name it `middleware.ts`.
- **Closed-over variables in inline actions are sent to the client and back.** Next.js encrypts them, and the docs add: "We don't recommend relying on encryption alone to prevent sensitive values from being exposed on the client" ([Data Security](https://nextjs.org/docs/app/guides/data-security)).
- **CSRF for Server Actions**: only `POST` invokes them, and Next.js compares the `Origin` header to the `Host` header. Behind a proxy, extra trusted hosts go in `experimental.serverActions.allowedOrigins` in `next.config`; treat a broad pattern there as a finding ([Data Security](https://nextjs.org/docs/app/guides/data-security)). The docs describe this check for Server Actions only; do not assume it covers Route Handlers. A cookie-authenticated, state-changing handler needs its own CSRF defence.
- **No mutations during render.** A `GET` page that logs out or writes based on `searchParams` is a CSRF vector; use a Server Action ([Data Security](https://nextjs.org/docs/app/guides/data-security)).
- **`NEXT_PUBLIC_*` is frozen at build time** and present in every bundle; rotating the value in the environment does not remove it from already-built assets ([Environment Variables](https://nextjs.org/docs/app/guides/environment-variables)).
