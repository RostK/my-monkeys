---
title: Choose z.strictObject(), z.object() or z.looseObject() for Unknown Keys
impact: MEDIUM-HIGH
impactDescription: Keeping unknown keys leaks unexpected data; z.strictObject() rejects them and catches schema mismatches, z.object() silently strips them, z.looseObject() keeps them
tags: object, strictObject, looseObject, unknown-keys
---

## Choose z.strictObject(), z.object() or z.looseObject() for Unknown Keys

By default, `z.object()` silently removes unrecognized keys from the parsed result. This can hide schema/data mismatches. Use `z.strictObject()` to reject unknown keys (catching errors), `z.object()` when stripping is what you want, and `z.looseObject()` only when unknown keys must be kept.

**Default behavior (z.object() - silent removal):**

```typescript
import * as z from "zod"

const userSchema = z.object({
  id: z.string(),
  name: z.string(),
})

const input = {
  id: '123',
  name: 'John',
  role: 'admin',  // Extra field
  secretToken: 'abc123',  // Another extra field
}

const user = userSchema.parse(input)
// { id: '123', name: 'John' }
// Extra fields silently removed - was this intentional?
```

**Using z.strictObject() to catch schema mismatches:**

```typescript
import * as z from "zod"

const userSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
})

const input = {
  id: '123',
  name: 'John',
  role: 'admin',
}

userSchema.parse(input)
// ZodError: Unrecognized key: "role"

// This catches:
// - Client sending fields the server doesn't expect
// - Schema out of sync with actual data structure
// - Typos in field names
```

**When to use each mode:**

```typescript
// z.strictObject() - Catch unexpected data (API contracts)
const apiRequestSchema = z.strictObject({
  action: z.string(),
  payload: z.unknown(),
})  // Fail if client sends unknown fields

// z.object() - Clean up data (stripping is the default)
const dbInsertSchema = z.object({
  name: z.string(),
  email: z.string(),
})  // Removes metadata before insert

// z.looseObject() - Keep everything (pass-through proxy)
const proxySchema = z.looseObject({
  id: z.string(),
})  // Keep fields we don't validate

const input = { id: '123', extra: 'data' }
proxySchema.parse(input)  // { id: '123', extra: 'data' }
```

**Choosing the right mode:**

| Mode | Behavior | Use When |
|------|----------|----------|
| `z.strictObject()` | Reject unknown keys | API contracts, security-sensitive, debugging |
| `z.object()` (default) | Remove unknown keys | General validation, data cleaning |
| `z.looseObject()` | Keep unknown keys | Proxying, partial validation |

**Switching modes for an existing schema:**

```typescript
const userSchema = z.object({
  id: z.string(),
  name: z.string(),
})

// Reuse the shape - no need to repeat the fields
const strictUserSchema = z.strictObject(userSchema.shape)
const looseUserSchema = z.looseObject(userSchema.shape)

// And back to stripping
const strippingUserSchema = z.object(strictUserSchema.shape)
```

**Handling specific unknown keys:**

```typescript
const schema = z.object({
  id: z.string(),
  name: z.string(),
}).catchall(z.unknown())  // Allow any additional fields of any type

// Or restrict additional fields to specific type
const metadataSchema = z.object({
  id: z.string(),
}).catchall(z.string())  // Only allow string extras
```

**When NOT to use this pattern:**
- `z.strictObject()`: When forwarding data to another system that may add fields
- `z.looseObject()`: When you need to ensure only known fields are stored

Reference: [Zod API - Objects](https://zod.dev/api#objects)
