---
title: Provide Custom Error Messages
impact: HIGH
impactDescription: Default messages like "Invalid input: expected string, received number" confuse users; custom messages set with the `error` parameter, like "Email is required", are actionable
tags: error, messages, user-experience, validation
---

## Provide Custom Error Messages

Zod's default error messages are technical and confusing for end users. Provide custom messages that are clear, specific, and actionable. In Zod 4 every schema and every check takes its custom text through one parameter, `error`, which is either a string or a function that returns one. This dramatically improves user experience when validation fails.

**Incorrect (default error messages):**

```typescript
import * as z from "zod"

const signupSchema = z.object({
  email: z.email(),
  password: z.string().min(8),
  age: z.number().min(18),
})

signupSchema.parse({ email: 'bad', password: '123', age: 15 })
// ZodError issues:
// - "Invalid email address"
// - "Too small: expected string to have >=8 characters"
// - "Too small: expected number to be >=18"
// Users see: "Too small: expected string to have >=8 characters" - what string?
```

**Correct (custom error messages):**

```typescript
import * as z from "zod"

const signupSchema = z.object({
  // A function tells "missing" apart from "present but invalid"
  email: z.email({
    error: (issue) =>
      issue.input === undefined
        ? 'Email is required'
        : 'Please enter a valid email address',
  }),

  password: z
    .string({ error: 'Password is required' })
    .min(8, { error: 'Password must be at least 8 characters' }),

  age: z
    .number({
      error: (issue) =>
        issue.input === undefined ? 'Age is required' : 'Age must be a number',
    })
    .min(18, { error: 'You must be at least 18 years old' }),
})

signupSchema.parse({ email: 'bad', password: '123', age: 15 })
// ZodError issues:
// - "Please enter a valid email address"
// - "Password must be at least 8 characters"
// - "You must be at least 18 years old"
```

**Forms of the `error` parameter and when each message is used:**

```typescript
const schema = z
  .string({
    // Runs when the value is not a string at all
    error: (issue) =>
      issue.input === undefined
        ? 'This field is required'  // Field is missing
        : 'This field must be text',  // Wrong type (e.g., number instead of string)
  })
  .min(1, { error: 'Cannot be empty' })  // When length < 1
  .max(100, 'Too long')  // A bare string is shorthand for { error: 'Too long' }
  .regex(/^[a-z0-9-]+$/, { error: 'Only lowercase letters, digits and dashes' })

// The function receives the issue, so the text can use its details
const password = z.string().min(8, {
  error: (issue) => `Password must have ${issue.minimum} characters or more`,
})
```

**Using one error function for consistent messaging:**

```typescript
// Apply globally - runs for every schema that has no message of its own
z.config({
  customError: (issue) => {
    // Customize messages by issue code
    if (issue.code === 'too_small') {
      if (issue.origin === 'string') {
        return `Must be at least ${issue.minimum} characters`
      }
      if (issue.origin === 'number') {
        return `Must be at least ${issue.minimum}`
      }
    }

    if (issue.code === 'invalid_type') {
      if (issue.expected === 'string') {
        return 'Must be text'
      }
    }

    // Returning undefined falls back to Zod's default message
    return undefined
  },
})

// Or per parse
schema.parse(data, {
  error: (issue) => (issue.code === 'invalid_type' ? 'Wrong type' : undefined),
})
```

Precedence, highest first: the `error` on the failing check, the `error` on the schema, the `error` passed to `.parse()`, then the global `customError`. A message set on the schema always wins over a per-parse or global one.

**Good error message principles:**
- Say what's wrong: "Password too short" not "Invalid password"
- Say how to fix it: "at least 8 characters" not just "too short"
- Use user's language: "email" not "string field at path .email"
- Be specific: "Must be a positive number" not "Invalid"

**When NOT to use this pattern:**
- Internal development scripts where technical errors are fine
- When you'll map errors to user-facing messages in the UI layer

Reference: [Zod Error Customization](https://zod.dev/error-customization)
