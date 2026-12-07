---
title: Use Zod Mini for Bundle-Sensitive Applications
impact: LOW-MEDIUM
impactDescription: For a minimal script Zod Mini is ~1.9kb gzipped against ~5.4kb for regular Zod 4 (about 64% smaller); the full Zod API is ~17kb
tags: perf, bundle, mini, tree-shaking
---

## Use Zod Mini for Bundle-Sensitive Applications

For frontend applications where bundle size is critical, import from `zod/mini` instead of `zod`. Zod Mini ships in the same `zod` package and provides the same validation capabilities with a functional API that tree-shakes better, so the bundle only carries the checks you actually use.

**When to consider Zod Mini:**

```typescript
// Your app if:
// - Bundle size is critical (mobile-first, slow networks)
// - Edge functions with size limits
// - Simple validation needs (no complex transforms)
// - Tree-shaking is important

// Zod: methods on every schema, larger bundle
import * as z from "zod"

// Zod Mini: functions imported individually, smaller bundle when tree-shaken
import * as z from "zod/mini"
```

**Standard Zod (method chaining):**

```typescript
import * as z from "zod"

// Methods are attached to schema objects - hard to tree-shake
const userSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.email(),
  age: z.number().int().positive(),
})

const result = userSchema.safeParse(data)
```

**Zod Mini (functional API):**

```typescript
import * as z from "zod/mini"

// Checks are functions passed to .check() - tree-shakeable
const userSchema = z.object({
  name: z.string().check(z.minLength(1), z.maxLength(100)),
  email: z.email(),
  age: z.int().check(z.positive()),
})

const result = userSchema.safeParse(data)
```

**API differences:**

```typescript
// Standard Zod
z.string().min(5).max(100)
z.number().positive()
z.array(z.string()).min(1)
z.string().optional()
schema.parse(data)
schema.safeParse(data)

// Zod Mini
z.string().check(z.minLength(5), z.maxLength(100))
z.number().check(z.positive())
z.array(z.string()).check(z.minLength(1))
z.optional(z.string())
schema.parse(data)       // Parsing methods are the same
schema.safeParse(data)
```

**When to stick with regular Zod:**

```typescript
// Use regular Zod when:
// - Server-side where bundle size doesn't matter
// - Complex schemas with many transforms
// - Need full method chaining ergonomics
// - Bundle size isn't a constraint

// The 17kb isn't huge - only optimize if needed
// Server: 17kb is negligible
// Browser: measure before switching
```

**Shared schemas between packages:**

```typescript
// shared-schemas/package.json
{
  "dependencies": {
    "zod": "^4.0.0"  // One package: import "zod/mini" for frontend-shared schemas
  }
}

// If you need both, Zod Mini schemas work with regular Zod
// But prefer consistency - pick one for your codebase
```

**Bundle size comparison:**

Gzipped size of a minimal script (one `z.boolean()` schema and one `parse` call), as published on zod.dev:

| Import | Gzipped Size | Use Case |
|--------|--------------|----------|
| `zod` | ~5.4kb core, ~17kb with the full API | Full features |
| `zod/mini` | ~1.9kb | Bundle-critical |

**When NOT to use this pattern:**
- Server-side applications (bundle size irrelevant)
- When method chaining ergonomics are preferred
- Complex schemas that benefit from full API

Reference: [Zod Mini](https://zod.dev/packages/mini)
