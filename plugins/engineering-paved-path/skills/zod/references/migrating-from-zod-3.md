# Coming from Zod 3

This skill targets **Zod 4** (`import * as z from "zod"`). Every rule and example in it uses the
Zod 4 API only. This page is the one place that names Zod 3 APIs, so that code written for Zod 3 can
be recognised and moved to its Zod 4 form.

How to read the table:

- **Deprecated** means the Zod 3 form still runs in Zod 4 but should not appear in new code.
- **Removed** means the Zod 3 form no longer exists in Zod 4.
- The source column links to the zod.dev section that states the change.

<!-- zod3-migration:start -->

| Zod 3 | Status in Zod 4 | Zod 4 form | Source |
| --- | --- | --- | --- |
| `z.string().email()` | Deprecated | `z.email()` | [changelog: deprecates .email() etc](https://zod.dev/v4/changelog#deprecates-email-etc) |
| `z.string().url()`, `z.string().uuid()`, `z.string().cuid()`, `z.string().cuid2()`, `z.string().ulid()`, `z.string().nanoid()`, `z.string().emoji()`, `z.string().base64()`, `z.string().base64url()` | Deprecated | `z.url()`, `z.uuid()`, `z.cuid()`, `z.cuid2()`, `z.ulid()`, `z.nanoid()`, `z.emoji()`, `z.base64()`, `z.base64url()`. `z.uuid()` is stricter (RFC 9562/4122); use `z.guid()` for any 8-4-4-4-12 hex string | [changelog: deprecates .email() etc](https://zod.dev/v4/changelog#deprecates-email-etc), [stricter .uuid()](https://zod.dev/v4/changelog#stricter-uuid) |
| `z.string().datetime()`, `z.string().date()`, `z.string().time()`, `z.string().duration()` | Deprecated | `z.iso.datetime()`, `z.iso.date()`, `z.iso.time()`, `z.iso.duration()` | [changelog: deprecates .email() etc](https://zod.dev/v4/changelog#deprecates-email-etc), [API: ISO datetimes](https://zod.dev/api#iso-datetimes) |
| `z.string().ip()` | Removed | `z.ipv4()` or `z.ipv6()`; `z.union([z.ipv4(), z.ipv6()])` to accept both | [changelog: drops z.string().ip()](https://zod.dev/v4/changelog#drops-zstringip) |
| `z.string().ipv4()`, `z.string().ipv6()` | Deprecated | `z.ipv4()`, `z.ipv6()` | [changelog: deprecates .email() etc](https://zod.dev/v4/changelog#deprecates-email-etc) |
| `errorMap` (schema parameter) | Removed (renamed) | `error: (issue) => string or undefined` | [changelog: drops errorMap](https://zod.dev/v4/changelog#drops-errormap) |
| `required_error`, `invalid_type_error` | Removed | `error: (issue) => issue.input === undefined ? "Required" : "Not a string"` | [changelog: drops invalid_type_error and required_error](https://zod.dev/v4/changelog#drops-invalid_type_error-and-required_error) |
| `{ message: "..." }` as a schema or check parameter | Deprecated | `{ error: "..." }` (a string, or a function that returns one) | [changelog: deprecates message parameter](https://zod.dev/v4/changelog#deprecates-message-parameter) |
| `error.flatten()` | Deprecated | `z.flattenError(error)`, which returns `{ formErrors, fieldErrors }` | [changelog: deprecates .flatten()](https://zod.dev/v4/changelog#deprecates-flatten), [error formatting: z.flattenError()](https://zod.dev/error-formatting#zflattenerror) |
| `error.format()` | Deprecated | `z.treeifyError(error)`, which returns nested `{ errors, properties, items }` | [changelog: deprecates .format()](https://zod.dev/v4/changelog#deprecates-format), [error formatting: z.treeifyError()](https://zod.dev/error-formatting#ztreeifyerror) |
| `A.merge(B)` | Deprecated | `A.extend(B.shape)`, or `z.object({ ...A.shape, ...B.shape })` (best `tsc` performance) | [changelog: deprecates .merge()](https://zod.dev/v4/changelog#deprecates-merge) |
| `z.object({...}).strict()` | Deprecated (legacy, still available) | `z.strictObject({...})` | [changelog: deprecates .strict() and .passthrough()](https://zod.dev/v4/changelog#deprecates-strict-and-passthrough) |
| `z.object({...}).passthrough()` | Deprecated (legacy, still available) | `z.looseObject({...})` | [changelog: deprecates .strict() and .passthrough()](https://zod.dev/v4/changelog#deprecates-strict-and-passthrough) |
| `A.nonstrict()` | Removed | Nothing to call: `z.object()` strips unknown keys by default. To turn a strict object back into a stripping one, use `z.object(A.shape)` | [changelog: drops .nonstrict()](https://zod.dev/v4/changelog#drops-nonstrict), [deprecates .strip()](https://zod.dev/v4/changelog#deprecates-strip) |
| `A.deepPartial()` | Removed | No direct replacement. Apply `.partial()` at each nesting level that needs it | [changelog: drops .deepPartial()](https://zod.dev/v4/changelog#drops-deeppartial) |
| `ctx.path` inside `.superRefine()` | Removed | Not available. Set `path` on the issue you add (relative to the schema being refined), or pass `path` in the `.refine()` options | [changelog: drops ctx.path](https://zod.dev/v4/changelog#drops-ctxpath), [API: refinements](https://zod.dev/api#refinements) |
| `z.object({ a: z.unknown() })` accepting `{}` (also `z.any()`) | Changed. The inferred key is no longer optional in any 4.x; **from v4.4.0** the key must also be present at parse time (`{ a: undefined }` passes, `{}` fails) | `z.unknown().optional()` for a key that may be absent | [changelog: changes z.unknown() optionality](https://zod.dev/v4/changelog#changes-zunknown-optionality) |

<!-- zod3-migration:end -->

## Version notes

- The `z.unknown()` and `z.any()` parse-time behaviour depends on the 4.x minor: v4.3 and earlier
  accept a missing key, v4.4.0 and later reject it. Write `.optional()` whenever the key may be
  absent, and the schema behaves the same on every 4.x.
- A project still on Zod 3 is out of scope for this skill. Use the table to translate, and prefer
  the project's own instructions where they pin a version.

## Sources

- [Zod 4 migration guide](https://zod.dev/v4/changelog)
- [Formatting errors](https://zod.dev/error-formatting)
- [Defining schemas (API)](https://zod.dev/api)
