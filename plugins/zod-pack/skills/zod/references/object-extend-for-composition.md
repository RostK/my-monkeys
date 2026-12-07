---
title: Use extend() or Shape Spread for Adding Fields
impact: MEDIUM-HIGH
impactDescription: Combining objects by hand loses type information; extend() and shape spread preserve types and allow overriding fields safely
tags: object, extend, shape, composition, inheritance
---

## Use extend() or Shape Spread for Adding Fields

When building on existing schemas, derive the new schema from the old one: use `.extend()` to add or override fields, or spread the base schema's `.shape` into a new `z.object()`. Both preserve type information and keep the derived schema in sync with its base. Retyping the base fields by hand does neither.

**Incorrect (retyping the base fields by hand):**

```typescript
import * as z from "zod"

const baseUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.email(),
})

// Base fields copied by hand - no link to baseUserSchema
const adminUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),  // Already drifted: the format check is gone
  role: z.literal('admin'),
  permissions: z.array(z.string()),
})

// Problems:
// 1. If baseUserSchema changes, adminUserSchema silently stays behind
// 2. Validation rules drift between the copies
// 3. Nothing in the code says an admin user is a user
```

**Correct (using extend):**

```typescript
import * as z from "zod"

const baseUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.email(),
})

// Extend to add fields
const adminUserSchema = baseUserSchema.extend({
  role: z.literal('admin'),
  permissions: z.array(z.string()),
})

type AdminUser = z.infer<typeof adminUserSchema>
// {
//   id: string;
//   name: string;
//   email: string;
//   role: 'admin';
//   permissions: string[];
// }

// Override existing fields
const strictEmailSchema = baseUserSchema.extend({
  email: z.email().endsWith('@company.com'),  // Stricter validation
})
```

**Correct (using shape spread):**

```typescript
// Same result as extend(), written as a plain object
const adminUserSchema = z.object({
  ...baseUserSchema.shape,
  role: z.literal('admin'),
  permissions: z.array(z.string()),
})

// Later keys win, so this also overrides fields
// Spread is cheaper for the TypeScript compiler than long extend() chains,
// and makes the strictness of the result visible (z.object / z.strictObject / z.looseObject)
```

**Building hierarchies with extend:**

```typescript
// Base entity with common fields
const entitySchema = z.object({
  id: z.uuid(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

// User extends entity
const userSchema = entitySchema.extend({
  email: z.email(),
  name: z.string(),
})

// Product extends entity
const productSchema = entitySchema.extend({
  name: z.string(),
  price: z.number().positive(),
  sku: z.string(),
})

// Order extends entity with references
const orderSchema = entitySchema.extend({
  userId: z.uuid(),
  items: z.array(z.object({
    productId: z.uuid(),
    quantity: z.number().int().positive(),
  })),
  total: z.number().positive(),
})
```

**Combining extend with other methods:**

```typescript
const baseSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
})

// Create input: no id, add password
const createSchema = baseSchema
  .omit({ id: true })
  .extend({
    password: z.string().min(8),
  })

// Update input: all optional except id
const updateSchema = baseSchema
  .partial()
  .extend({
    id: z.string(),  // Override to make required
  })
```

**Combining two independent schemas:**

```typescript
const addressSchema = z.object({
  street: z.string(),
  city: z.string(),
})

const contactSchema = z.object({
  email: z.email(),
  phone: z.string(),
})

// Pass the second schema's shape to extend()
const customerSchema = addressSchema.extend(contactSchema.shape)
// { street: string; city: string; email: string; phone: string }

// Or spread both shapes (best tsc performance)
const customerSchema2 = z.object({
  ...addressSchema.shape,
  ...contactSchema.shape,
})
```

**Schemas that carry refinements:**

```typescript
const rangeSchema = z.object({
  min: z.number(),
  max: z.number(),
}).refine((r) => r.min <= r.max, { error: 'min must not exceed max', path: ['max'] })

// extend() on a refined schema can throw: always when it overwrites an existing key, and per the
// Zod docs on any refined schema (4.4 lets a pure addition through). safeExtend() is safe on every 4.x.
// pick(), omit() and partial() also throw on a refined object schema: derive first, refine last.
const labelledRangeSchema = rangeSchema.safeExtend({
  label: z.string(),
})
// safeExtend() will not let you replace a field with a non-assignable schema
```

**When NOT to use this pattern:**
- When the combined type is not a plain object, such as a union (use intersection)
- When you need to remove fields (use omit)

Reference: [Zod API - extend](https://zod.dev/api#extend)
