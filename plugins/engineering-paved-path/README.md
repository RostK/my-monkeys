# Engineering Paved Path (deprecated)

> **Deprecated since 3.0.0.** This plugin is now a bundle: it ships no skills and no hooks, and
> depends on [`engineering-core`](../engineering-core) and the four convention packs
> ([`typescript-pack`](../typescript-pack), [`zod-pack`](../zod-pack),
> [`react-next-pack`](../react-next-pack), [`node-backend-pack`](../node-backend-pack)). Updating to
> 3.0.0 installs all five. **For a new project, do not install this plugin:** install
> `engineering-core` and the packs for your stack.

What moved where, and the `.claude/engineering.json` that keeps 2.x behaviour, are in
[MIGRATION-3.0.md](MIGRATION-3.0.md).

**Only some packs?** The bundle installs all four. To keep a subset, uninstall
`engineering-paved-path`, uninstall the packs you do not want, and list the ones you keep in
`packs` in `.claude/engineering.json`.

## Versioning

See [CHANGELOG.md](CHANGELOG.md).
