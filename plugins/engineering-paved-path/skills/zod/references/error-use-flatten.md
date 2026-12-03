---
title: Use z.flattenError() for Form Error Display
impact: HIGH
impactDescription: Raw ZodError.issues requires manual path parsing; z.flattenError() provides field-keyed errors ready for flat forms, z.treeifyError() covers nested schemas, z.prettifyError() covers logs
tags: error, flatten, forms, user-experience
---

## Use z.flattenError() for Form Error Display

`ZodError.issues` is an array that requires manual processing to map errors to form fields. `z.flattenError(error)` returns an object with `fieldErrors` keyed by field name, ready for form libraries and UI display. It is meant for flat (one level deep) schemas; use `z.treeifyError(error)` when the schema is nested and `z.prettifyError(error)` when the reader is a log.

**Incorrect (manual issue processing):**

```typescript
import * as z from "zod"

const formSchema = z.object({
  email: z.email('Invalid email'),
  password: z.string().min(8, 'Password too short'),
  name: z.string().min(1, 'Name required'),
})

function getFieldErrors(error: z.ZodError) {
  const errors: Record<string, string> = {}

  for (const issue of error.issues) {
    // Manual path joining - error prone
    const field = issue.path.join('.')
    if (!errors[field]) {
      errors[field] = issue.message
    }
  }

  return errors
}

const result = formSchema.safeParse(data)
if (!result.success) {
  const errors = getFieldErrors(result.error)
  // { email: 'Invalid email', name: 'Name required' }
}
```

**Correct (using z.flattenError):**

```typescript
import * as z from "zod"

const formSchema = z.object({
  email: z.email('Invalid email'),
  password: z.string().min(8, 'Password too short'),
  name: z.string().min(1, 'Name required'),
})

const result = formSchema.safeParse(data)

if (!result.success) {
  const { formErrors, fieldErrors } = z.flattenError(result.error)

  // formErrors: string[] - top-level errors (from .refine on the object)
  // fieldErrors: { [key]: string[] } - errors by field

  // Ready for form display
  console.log(fieldErrors)
  // {
  //   email: ['Invalid email'],
  //   password: ['Password too short'],
  //   name: ['Name required']
  // }
}
```

**With React Hook Form:**

```typescript
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'

const { register, formState: { errors } } = useForm({
  resolver: zodResolver(formSchema),
})

// errors are already keyed by field by the resolver
// <input {...register('email')} />
// {errors.email && <span>{errors.email.message}</span>}
```

**For nested objects and arrays, use z.treeifyError():**

```typescript
const orderSchema = z.object({
  email: z.email('Invalid email'),
  profile: z.object({
    name: z.string().min(1, 'Name required'),
  }),
  items: z.array(z.object({
    quantity: z.number().positive('Quantity must be positive'),
  })),
})

const result = orderSchema.safeParse(data)

if (!result.success) {
  // z.flattenError() keeps only the first path segment, so every error under
  // `profile` or `items` would collapse into one list
  const tree = z.treeifyError(result.error)
  // {
  //   errors: [],
  //   properties: {
  //     email: { errors: ['Invalid email'] },
  //     profile: {
  //       errors: [],
  //       properties: { name: { errors: ['Name required'] } }
  //     },
  //     items: {
  //       errors: [],
  //       items: [
  //         { errors: [], properties: { quantity: { errors: ['Quantity must be positive'] } } }
  //       ]
  //     }
  //   }
  // }

  // Access nested errors with optional chaining
  tree.properties?.profile?.properties?.name?.errors  // ['Name required']
  tree.properties?.items?.items?.[0]?.properties?.quantity?.errors  // ['Quantity must be positive']
}
```

**For logs and CLI output, use z.prettifyError():**

```typescript
const result = orderSchema.safeParse(data)

if (!result.success) {
  console.error(z.prettifyError(result.error))
  // ✖ Invalid email
  //   → at email
  // ✖ Name required
  //   → at profile.name
  // ✖ Quantity must be positive
  //   → at items[0].quantity
}
```

**Choosing a formatter:**

| Reader | Formatter | Shape |
| --- | --- | --- |
| Flat form | `z.flattenError(error)` | `{ formErrors, fieldErrors }` |
| Nested form, arrays | `z.treeifyError(error)` | nested `{ errors, properties, items }` |
| Logs, CLI, developer | `z.prettifyError(error)` | multi-line string |

**When NOT to use this pattern:**
- When you need access to full issue metadata (code, path as array) - read `error.issues` directly
- When using a form library that expects different error format

Reference: [Zod - Formatting Errors](https://zod.dev/error-formatting)
