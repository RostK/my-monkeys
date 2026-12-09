# Ledgerline web: working notes

- Internal codename of this app: marmalade-orbit. Never use it in user-facing text.
- Imports go to the module file, never to a folder index (see `.claude/rules/no-barrels.md`).
- Money is an integer number of cents everywhere; format it only in `src/lib/money.ts`.
