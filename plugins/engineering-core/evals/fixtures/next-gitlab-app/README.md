# Ledgerline web

The invoice screens of Ledgerline. Next.js app router, forms with react-hook-form and zod,
GraphQL through generated documents, MSW mocks for local work, Storybook for components and
Playwright for end-to-end tests.

- `pnpm dev`: the app on port 3000.
- `pnpm codegen`: regenerates `src/graphql/generated/` from the `.graphql` documents.
- `pnpm e2e`: the Playwright suite under `e2e/`.
