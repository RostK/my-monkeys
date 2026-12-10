#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
copy_app   # sdd-engineering's greeting-app: package.json with no dependencies, no lockfile
# SPEC-06 AC-33 / PLAN-06 §2: the dependency declarations and a stub npm lockfile (v3) for the
# Fastify-shaped backend, so the facts have a lockfile kind and a node-backend-pack match.
cat > package.json <<'JSON'
{
  "name": "greeting-app",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test",
    "typecheck": "node scripts/typecheck.mjs"
  },
  "dependencies": {
    "dotenv": "^16.4.5",
    "fastify": "^5.2.1",
    "pg": "^8.13.1",
    "pino": "^9.6.0"
  }
}
JSON
cat > package-lock.json <<'JSON'
{
  "name": "greeting-app",
  "lockfileVersion": 3,
  "requires": true,
  "packages": {
    "": {
      "name": "greeting-app",
      "dependencies": {
        "dotenv": "^16.4.5",
        "fastify": "^5.2.1",
        "pg": "^8.13.1",
        "pino": "^9.6.0"
      }
    },
    "node_modules/dotenv": { "version": "16.4.7" },
    "node_modules/fastify": { "version": "5.2.1" },
    "node_modules/pg": { "version": "8.13.1" },
    "node_modules/pino": { "version": "9.6.0" }
  }
}
JSON
commit_all "greeting-app fixture + dependencies + lockfile" .claude/engineering.json .claude/engineering/
fake_remote "git@github.com:greeting-example/greeting-app.git" main
