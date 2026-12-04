---
title: Implement Internationalized Error Messages
impact: HIGH
impactDescription: Hardcoded English messages exclude non-English users; locale-aware `error` functions enable localized messages for global applications
tags: error, i18n, localization, internationalization
---

## Implement Internationalized Error Messages

Hardcoded error messages in English exclude users who speak other languages. Use a locale-aware `error` function (or one of Zod's built-in locales) to provide localized messages based on user locale, making your application accessible globally.

**Incorrect (hardcoded English messages):**

```typescript
import * as z from "zod"

const userSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.email('Invalid email address'),
  age: z.number().min(18, 'You must be at least 18 years old'),
})

// French users see English errors - poor UX
// A message set on the schema also outranks any per-parse or global error
// function, so these strings cannot be translated later without editing the schema
```

**Correct (localized error messages):**

```typescript
import * as z from "zod"

// Translation dictionaries
const translations = {
  en: {
    required: 'This field is required',
    invalidEmail: 'Please enter a valid email address',
    tooShort: (min: number) => `Must be at least ${min} characters`,
    tooYoung: (min: number) => `You must be at least ${min} years old`,
  },
  fr: {
    required: 'Ce champ est obligatoire',
    invalidEmail: 'Veuillez entrer une adresse email valide',
    tooShort: (min: number) => `Doit contenir au moins ${min} caractères`,
    tooYoung: (min: number) => `Vous devez avoir au moins ${min} ans`,
  },
  es: {
    required: 'Este campo es requerido',
    invalidEmail: 'Por favor ingrese un correo electrónico válido',
    tooShort: (min: number) => `Debe tener al menos ${min} caracteres`,
    tooYoung: (min: number) => `Debes tener al menos ${min} años`,
  },
} as const

type Locale = keyof typeof translations

// Returns an error function: (issue) => string | undefined
function createErrorFn(locale: Locale): z.core.$ZodErrorMap {
  const t = translations[locale]

  return (issue) => {
    switch (issue.code) {
      case 'invalid_type':
        if (issue.input === undefined) {
          return t.required
        }
        break

      case 'invalid_format':
        if (issue.format === 'email') {
          return t.invalidEmail
        }
        break

      case 'too_small':
        if (issue.origin === 'string') {
          return t.tooShort(Number(issue.minimum))
        }
        if (issue.origin === 'number') {
          return t.tooYoung(Number(issue.minimum))
        }
        break
    }

    // undefined falls back to the next error function, then to Zod's default
    return undefined
  }
}

// The schema carries no message text of its own
const userSchema = z.object({
  name: z.string().min(1),
  email: z.email(),
  age: z.number().min(18),
})

// Usage with the user's locale, passed per parse
const userLocale: Locale = 'fr'

const result = userSchema.safeParse(
  { name: '', email: 'bad', age: 15 },
  { error: createErrorFn(userLocale) }
)

// French error messages:
// - "Doit contenir au moins 1 caractères"
// - "Veuillez entrer une adresse email valide"
// - "Vous devez avoir au moins 18 ans"
```

Pass the function per parse on a server: each request has its own locale, and a per-parse `error` never leaks into another request.

**Using Zod's built-in locales:**

```typescript
import * as z from "zod"

// Zod ships translations of its default messages; `en` is loaded by default
z.config(z.locales.fr())

// Load only the locale you need, on demand
async function loadLocale(locale: string) {
  const { default: localeFn } = await import(`zod/v4/locales/${locale}.js`)
  z.config(localeFn())
}

await loadLocale('fr')
```

**Setting your own error function globally:**

```typescript
// At application startup, when the whole process serves one locale
// (a browser app, a CLI)
const userLocale = getUserLocale()  // From cookie, navigator.language, etc.
z.config({ customError: createErrorFn(userLocale) })

// All schemas without their own message now use localized messages
```

`z.config()` is process-wide. Do not call it per request on a server that serves several locales at once; use the per-parse `error` shown above.

**With i18n libraries (react-intl, i18next):**

```typescript
import { useIntl } from 'react-intl'

function useZodErrorFn(): z.core.$ZodErrorMap {
  const intl = useIntl()

  return (issue) => {
    switch (issue.code) {
      case 'too_small':
        return intl.formatMessage(
          { id: 'validation.tooShort' },
          { min: Number(issue.minimum) }
        )
      // ...
    }
    return undefined
  }
}

// const errorFn = useZodErrorFn()
// schema.safeParse(values, { error: errorFn })
```

The `error` function runs during parsing, not when the schema is defined. To translate at render time instead, keep the issues and translate each one in the UI, using `issue.code` as the translation key.

**When NOT to use this pattern:**
- Internal tools used only by your team
- Single-language applications

Reference: [Zod Error Customization - Internationalization](https://zod.dev/error-customization#internationalization)
