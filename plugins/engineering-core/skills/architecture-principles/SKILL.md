---
name: architecture-principles
description: "Stack-neutral architecture principles: dependencies point inward toward the domain, external systems sit behind ports with adapters, objects are wired in one composition root, and untrusted input is validated where it enters. Use when deciding where a piece of code belongs, which way a dependency may point, how to isolate a database, an API client or a vendor SDK, or when reviewing a design for layering problems, in any language or framework. It names no framework: for the concrete layout of a particular stack, use the skills that fill the backend-architecture and frontend-architecture roles."
---

# Architecture principles

Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on conflict; this skill fills gaps.

Four principles that hold for any codebase with a domain worth protecting. They say nothing
about folders, frameworks or libraries. The skills that fill the `backend-architecture` and
`frontend-architecture` roles (see `engineering-core:roles`) turn them into a concrete layout
for one stack; where no such skill is installed, apply these on their own and follow the
project's existing structure.

## 1. Dependencies point inward

Sort the code by how close it is to the reason the software exists:

- **Domain**: the rules and vocabulary of the business. No input/output, no framework types.
- **Application**: use cases that orchestrate the domain to do one thing a caller asked for.
- **Edges**: everything that talks to the outside. Delivery (HTTP handlers, CLI commands,
  message consumers, UI) on one side; infrastructure (databases, queues, other services,
  the file system, the clock) on the other.

**A module may depend only on modules at its own level or closer to the domain.** Source code
dependencies (imports, type references, inheritance) never point outward.

What to check:

- A domain or application module that imports a web framework type, a database client, an
  SDK, or an environment lookup has an outward dependency. Move the outward part to an edge.
- Delivery code that reaches past the application layer straight into storage skips the place
  where the rules live.
- An inner module that knows a delivery concern (a status code, a header, a rendering detail)
  has taken on an edge's job, even when no import shows it.

Data crossing a boundary is plain: values and simple structures the inner side defines. An
inner module does not receive an edge's request object or a storage library's row object as
its working type when that would tie it to the edge.

## 2. Ports and adapters

When inner code needs something from the outside (stored data, a message sent, the current
time, another service's answer), it states the need as an interface **in its own terms**: a
**port**. The port lives with the code that needs it. An **adapter** at the edge implements
the port with a real technology.

- The port's vocabulary is the domain's, not the vendor's. A port method reads like a
  business need; it does not mirror an SDK.
- Only an adapter imports the vendor library. Replacing the vendor changes one adapter.
- Tests of inner code use a hand-written or generated test double of the port. They need no
  network, no database and no patching of modules.
- A port is worth its cost when the dependency is external, slow, non-deterministic or likely
  to change. Pure helper code needs none.

Not every edge needs ceremony. The rule is the direction of the dependency; a port is the
tool for keeping that direction when the call has to go outward.

## 3. One composition root

Something has to choose the real adapters and hand them to the code that uses the ports. Do
that in **one place**, at the outermost point of the program's start-up: the composition root.

- Construct adapters there and pass them inward (constructor arguments, function parameters,
  or a container the root owns).
- No other module constructs an adapter or looks one up from a global. A `new` of a concrete
  external client inside application or domain code is a hidden outward dependency.
- Configuration and secrets are read at the root (or by a provider the root wires) and passed
  in as values. Inner code does not read the process environment.
- Tests build their own small root with test doubles. If that is hard, construction has
  leaked out of the root.

## 4. Validate untrusted input at the boundary

Data is untrusted when it comes from outside the process: a request, a file, a queue message,
an environment variable, another service's response, a model's output.

- **Parse it once, where it enters**, into a type the inner code can rely on. Reject what does
  not fit. Inside the boundary, code works with the parsed type and does not re-check.
- Define each shape once and derive the request, response and stored variants from it, so the
  boundary check and the inner types cannot drift apart.
- Validate what leaves as well when the consumer relies on the shape (a public response, an
  event another team reads).
- Authorization is a boundary concern too: decide who the caller is and what they may touch
  from verified session data before the use case runs, never from fields the caller supplied.

## Reviewing against these principles

For each new or changed dependency edge in a diff:

1. Which level is the importing module on, and which is the imported one?
2. Does the edge point outward? If so, name both ends and the principle it breaks.
3. Is there an existing port the code should have used, or is a new one warranted?
4. Was something constructed, or configuration read, outside the composition root?
5. Does untrusted data reach inner code without being parsed at the boundary?

Report an edge, not a feeling: cite the file, the line and the import or type reference. A
change that adds no cross-level edge breaks none of these principles. The project's own
documented structure outranks this skill on how the levels are named and laid out; it does
not change which way dependencies may point.

## What this skill does not cover

- The concrete folders, file names and wiring of a stack: the skills filling the
  `backend-architecture` and `frontend-architecture` roles.
- Framework, ORM or database mechanics: the `backend-framework`, `frontend-framework`,
  `data-access` and `schema-design` roles.
- Schema library syntax: the `validation` role. Security review: `engineering-core:security`.
