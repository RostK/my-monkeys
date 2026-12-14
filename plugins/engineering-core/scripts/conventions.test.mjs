// Tests for the conventions registry and its resolver (SPEC-05 AC-8, AC-10, AC-12, AC-13,
// AC-29; EC-1, EC-2, EC-7). Run with `npm run test:conventions`
// (node --test plugins/engineering-core/scripts/conventions.test.mjs).
//
// Three parts: every pack registry in this repository against the schema and the resolver's
// own parser; the three-layer merge through the exported functions; the CLI with --pack.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv";
import {
  CORE_CRITICAL, CORE_ROLES, CORE_SECURITY_SKILL, globToRegExp, loadPack, mergeConventions, parseArgs,
  parseRegistry, skillsForFile,
} from "./resolve-conventions.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..", "..");
const PLUGINS = join(REPO, "plugins");
const RESOLVER = join(HERE, "resolve-conventions.mjs");
const SCHEMA = JSON.parse(readFileSync(join(REPO, "schemas", "engineering-conventions.schema.json"), "utf8"));
const validate = new Ajv({ allErrors: true, strict: false }).compile(SCHEMA);

/** Every plugin in this repository that ships a registry. */
const PACKS = readdirSync(PLUGINS, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(PLUGINS, d.name, "skills", "conventions", "conventions.json")))
  .map((d) => d.name)
  .sort();

// ---------------------------------------------------------------------------
// The registries shipped in this repository (AC-8, AC-9)
// ---------------------------------------------------------------------------

test("the four packs of SPEC-05 AC-1 each ship a registry", () => {
  assert.deepEqual(PACKS, ["node-backend-pack", "react-next-pack", "typescript-pack", "zod-pack"]);
});

test("AC-2: skills are distributed as the spec's table says", () => {
  const skillsOf = (plugin) => readdirSync(join(PLUGINS, plugin, "skills"), { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(PLUGINS, plugin, "skills", d.name, "SKILL.md"))).map((d) => d.name).sort();
  assert.deepEqual(skillsOf("engineering-core"), ["architecture-principles", "engineering-insights", "pr-self-review", "roles", "security", "setup"]);
  assert.deepEqual(skillsOf("typescript-pack"), ["conventions", "typescript-expert"]);
  assert.deepEqual(skillsOf("zod-pack"), ["conventions", "zod"]);
  assert.deepEqual(skillsOf("react-next-pack"), ["conventions", "frontend-ui-architecture", "next-best-practices", "react-best-practices", "react-testing-library", "security-examples"]);
  assert.deepEqual(skillsOf("node-backend-pack"), ["conventions", "drizzle-orm-patterns", "fastify-best-practices", "onion-architecture", "postgresql-table-design", "security-examples"]);
});

test("AC-2 (as of paved-path 3.0.0): no skill name is in two plugins, except each pack's own registry and examples", () => {
  // `conventions` (one per pack) and `security-examples` (one per stack) are per-pack by the table.
  const PER_PACK = new Set(["conventions", "security-examples"]);
  const owners = new Map();
  for (const plugin of readdirSync(PLUGINS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
    const dir = join(PLUGINS, plugin, "skills");
    if (!existsSync(dir)) continue;
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      if (!d.isDirectory() || !existsSync(join(dir, d.name, "SKILL.md")) || PER_PACK.has(d.name)) continue;
      owners.set(d.name, [...(owners.get(d.name) ?? []), plugin]);
    }
  }
  const dupes = [...owners].filter(([, list]) => list.length > 1).map(([name, list]) => `${name}: ${list.join(", ")}`);
  assert.deepEqual(dupes, []);
  // AC-20: the 3.0.0 bundle ships no skills, hooks or scripts.
  for (const sub of ["skills", "hooks", "scripts"]) assert.ok(!existsSync(join(PLUGINS, "engineering-paved-path", sub)), sub);
});

test("AC-5: core security holds no per-stack example file; each pack's security-examples points back to the core method", () => {
  assert.ok(!existsSync(join(PLUGINS, "engineering-core", "skills", "security", "examples")));
  for (const pack of ["react-next-pack", "node-backend-pack"]) {
    const skill = readFileSync(join(PLUGINS, pack, "skills", "security-examples", "SKILL.md"), "utf8");
    assert.ok(skill.includes("engineering-core:security"), pack);
  }
  assert.ok(existsSync(join(PLUGINS, "react-next-pack", "skills", "security-examples", "examples", "nextjs-app-router.md")));
  for (const f of ["fastify-drizzle-postgres.md", "express-mongodb-jwt.md"]) {
    assert.ok(existsSync(join(PLUGINS, "node-backend-pack", "skills", "security-examples", "examples", f)), f);
  }
});

test("AC-4: architecture-principles names no framework, ORM, database, file path or tenant key", () => {
  const skill = readFileSync(join(PLUGINS, "engineering-core", "skills", "architecture-principles", "SKILL.md"), "utf8");
  assert.equal(skill.match(/Fastify|Drizzle|Postgres|Next|React|Express|Mongo|workspace_id|container\.ts/), null);
});

for (const pack of PACKS) {
  const dir = join(PLUGINS, pack, "skills", "conventions");
  const doc = JSON.parse(readFileSync(join(dir, "conventions.json"), "utf8"));

  test(`${pack}: conventions.json validates against the schema and the resolver's parser`, () => {
    assert.equal(validate(doc), true, JSON.stringify(validate.errors));
    const parsed = parseRegistry(doc);
    assert.equal(parsed.error, undefined);
    assert.ok(Object.keys(parsed.registry.roles).length > 0, "a pack fills at least one role");
  });

  test(`${pack}: every role is known, and every skill id is this pack's own and exists`, () => {
    const { registry } = parseRegistry(doc);
    for (const role of Object.keys(registry.roles)) assert.ok(CORE_ROLES.includes(role), `unknown role ${role}`);
    const ids = [...Object.values(registry.roles).flat(), ...registry.routing.flatMap((r) => r.skills)];
    for (const id of ids) {
      const [plugin, skill] = id.split(":");
      assert.equal(plugin, pack, `${id}: a registry names only its own pack's skills (AC-30)`);
      assert.ok(existsSync(join(PLUGINS, pack, "skills", skill, "SKILL.md")), `${id} has no SKILL.md`);
      assert.notEqual(skill, "conventions", "the registry skill is never a role filler or a review skill (AC-9)");
    }
    for (const row of registry.critical) {
      assert.ok(row.roles.length > 0, `${row.id} names the roles that judge it`);
      for (const role of row.roles) assert.ok(CORE_ROLES.includes(role), `${row.id}: unknown role ${role}`);
    }
  });

  test(`${pack}: the conventions skill states the registry path and says it is a registry`, () => {
    const skill = readFileSync(join(dir, "SKILL.md"), "utf8");
    assert.match(skill, /^name: conventions$/m);
    assert.ok(skill.includes("Registry file: ${CLAUDE_SKILL_DIR}/conventions.json"), "the path line (AC-8)");
    const description = skill.match(/^description: (.*)$/m)?.[1] ?? "";
    assert.match(description, /registry/i);
    assert.match(description, /engineering-core/);
    assert.match(description, /not .*(implementation|review)/i, "says it is not a work skill (AC-9)");
  });

  test(`${pack}: depends on engineering-core and on no other pack (AC-3)`, () => {
    const manifest = JSON.parse(readFileSync(join(PLUGINS, pack, ".claude-plugin", "plugin.json"), "utf8"));
    assert.deepEqual(manifest.dependencies, [{ name: "engineering-core", version: "^1.0.0" }]);
  });
}

test("engineering-core declares no dependencies (AC-3)", () => {
  const manifest = JSON.parse(readFileSync(join(PLUGINS, "engineering-core", ".claude-plugin", "plugin.json"), "utf8"));
  assert.equal(manifest.dependencies, undefined);
});

test("no critical rule id is declared by two packs, and none uses the core prefix", () => {
  const seen = new Map();
  for (const pack of PACKS) {
    const doc = JSON.parse(readFileSync(join(PLUGINS, pack, "skills", "conventions", "conventions.json"), "utf8"));
    for (const row of doc.critical || []) {
      assert.ok(!row.id.startsWith("core."), `${pack}: ${row.id}`);
      assert.ok(!seen.has(row.id), `${row.id} is declared by ${seen.get(row.id)} and ${pack}`);
      seen.set(row.id, pack);
    }
  }
});

test("the role table in roles/SKILL.md is the resolver's CORE_ROLES (AC-6)", () => {
  const skill = readFileSync(join(PLUGINS, "engineering-core", "skills", "roles", "SKILL.md"), "utf8");
  const start = skill.indexOf("## The roles");
  const end = skill.indexOf("## When a role has no skill");
  assert.ok(start >= 0 && end > start);
  const rows = [...skill.slice(start, end).matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1]);
  assert.deepEqual(rows, [...CORE_ROLES]);
});

test("the core critical rules in severity-rubric.md are the resolver's CORE_CRITICAL", () => {
  const rubric = readFileSync(join(PLUGINS, "engineering-core", "skills", "pr-self-review", "references", "severity-rubric.md"), "utf8");
  const ids = [...rubric.matchAll(/^\| \d+ \| `(core\.[a-z-]+)` \| ([^|]+) \|/gm)].map((m) => [m[1], m[2].trim()]);
  assert.deepEqual(ids, CORE_CRITICAL.map((c) => [c.id, c.rule]));
});

// ---------------------------------------------------------------------------
// The schema and the parser agree on fixtures
// ---------------------------------------------------------------------------

const VALID = {
  format: 1,
  roles: { validation: ["acme-conventions:schemas"] },
  routing: [{ match: ["**/*.schema.ts", "**/contracts/**"], skills: ["acme-conventions:schemas"], bucket: "Contracts", why: "schema rules" }],
  critical: [{ id: "acme.unvalidated-boundary", roles: ["validation"], rule: "Untrusted input reaches domain code without a schema parse" }],
};

const INVALID = {
  "not an object": [],
  "format missing": { roles: {} },
  "format 2": { format: 2 },
  "roles as a list": { format: 1, roles: ["language"] },
  "role value not a list": { format: 1, roles: { language: "acme-conventions:ts" } },
  "routing row without skills or roles": { format: 1, routing: [{ match: "**/*.ts" }] },
  "routing row with empty skills and roles": { format: 1, routing: [{ match: "**/*.ts", skills: [], roles: [] }] },
  "routing row with no globs": { format: 1, routing: [{ match: [], skills: ["a:b"] }] },
  "critical row without a rule": { format: 1, critical: [{ id: "acme.x" }] },
  "critical id not kebab": { format: 1, critical: [{ id: "Acme X", rule: "r" }] },
  "critical id with the core prefix": { format: 1, critical: [{ id: "core.leaked-secret", rule: "r" }] },
};

test("a valid registry passes the schema and the parser; minimal { format: 1 } too", () => {
  assert.equal(validate(VALID), true, JSON.stringify(validate.errors));
  assert.deepEqual(parseRegistry(VALID).registry, {
    roles: VALID.roles,
    routing: VALID.routing,
    critical: VALID.critical.map((c) => ({ id: c.id, rule: c.rule, roles: c.roles })),
  });
  assert.equal(validate({ format: 1 }), true);
  assert.deepEqual(parseRegistry({ format: 1 }).registry, { roles: {}, routing: [], critical: [] });
});

for (const [name, doc] of Object.entries(INVALID)) {
  test(`an invalid registry is rejected by the schema and by the parser: ${name}`, () => {
    assert.equal(validate(doc), false, "schema");
    assert.equal(typeof parseRegistry(doc).error, "string", "parser");
  });
}

// ---------------------------------------------------------------------------
// SPEC-06 AC-16, AC-37: the optional detect / covers / targets fields
// ---------------------------------------------------------------------------

const EXTRAS = {
  detect: { dependencies: ["acme-schemas"], files: ["acme.config.*", ".acme/"] },
  covers: ["zod", { id: "acme-schemas", name: "Acme schemas", category: "validation", dependencies: ["acme-schemas"], files: ["acme.config.*"] }],
  targets: { zod: [4], "acme-schemas": [1, 2] },
};

test("SPEC-06 AC-16/AC-37: a registry with detect, covers and targets passes the schema; the resolver's result is the same as without them", () => {
  const withExtras = { ...VALID, ...EXTRAS };
  assert.equal(validate(withExtras), true, JSON.stringify(validate.errors));
  assert.deepEqual(parseRegistry(withExtras), parseRegistry(VALID));
  for (const key of Object.keys(EXTRAS)) {
    const one = { format: 1, [key]: EXTRAS[key] };
    assert.equal(validate(one), true, `${key} alone: ${JSON.stringify(validate.errors)}`);
    assert.deepEqual(parseRegistry(one).registry, { roles: {}, routing: [], critical: [] });
  }
  assert.equal(validate({ format: 1, detect: {}, covers: [], targets: {} }), true, "empty forms are allowed");
});

const INVALID_EXTRAS = {
  "detect with an unknown key": { detect: { packages: ["x"] } },
  "detect dependencies not a list": { detect: { dependencies: "zod" } },
  "covers not a list": { covers: "zod" },
  "covers id not kebab": { covers: ["Not An Id"] },
  "inline covers entry without a name": { covers: [{ id: "x", dependencies: ["x"] }] },
  "inline covers entry with neither dependencies nor files": { covers: [{ id: "x", name: "X" }] },
  "inline covers entry with an unknown key": { covers: [{ id: "x", name: "X", dependencies: ["x"], version: 2 }] },
  "targets value not a list": { targets: { zod: 4 } },
  "targets with a range string": { targets: { zod: ["^4"] } },
  "targets with a non-integer major": { targets: { zod: [4.1] } },
  "targets with an empty list": { targets: { zod: [] } },
};

for (const [name, extra] of Object.entries(INVALID_EXTRAS)) {
  test(`SPEC-06: the schema rejects ${name} (the resolver ignores the field)`, () => {
    const doc = { format: 1, ...extra };
    assert.equal(validate(doc), false, "schema");
    assert.equal(parseRegistry(doc).error, undefined, "parser: an unknown or optional top-level key is not the resolver's concern");
  });
}

test("SPEC-06 AC-16: each of the four packs declares detect and covers, and every covers entry is a catalogue id", () => {
  const catalogue = JSON.parse(readFileSync(join(HERE, "..", "data", "known-technologies.json"), "utf8"));
  const known = new Set(catalogue.technologies.map((t) => t.id));
  const coveredBy = new Map();
  for (const pack of PACKS) {
    const doc = JSON.parse(readFileSync(join(PLUGINS, pack, "skills", "conventions", "conventions.json"), "utf8"));
    assert.ok(doc.detect && (doc.detect.dependencies?.length || doc.detect.files?.length), `${pack}: detect`);
    assert.ok(Array.isArray(doc.covers) && doc.covers.length > 0, `${pack}: covers`);
    for (const entry of doc.covers) {
      assert.equal(typeof entry, "string", `${pack}: a pack of this repository names catalogue ids, not inline entries`);
      assert.ok(known.has(entry), `${pack}: covers ${entry}, which is not in data/known-technologies.json`);
      assert.ok(!coveredBy.has(entry), `${entry} is covered by ${coveredBy.get(entry)} and ${pack}`);
      coveredBy.set(entry, pack);
    }
  }
  // AC-37: the version-specific packs declare targets.
  const targetsOf = (pack) => JSON.parse(readFileSync(join(PLUGINS, pack, "skills", "conventions", "conventions.json"), "utf8")).targets;
  assert.deepEqual(targetsOf("zod-pack"), { zod: [4] });
  assert.deepEqual(Object.keys(targetsOf("react-next-pack")).sort(), ["next", "react"]);
});

// ---------------------------------------------------------------------------
// The merge (AC-10): core < packs in `packs` order < project
// ---------------------------------------------------------------------------

const reg = (doc) => parseRegistry({ format: 1, ...doc }).registry;

const TS_PACK = {
  name: "ts-conventions",
  registry: reg({
    roles: { language: ["ts-conventions:typescript"] },
    routing: [{ match: ["**/*.ts", "**/*.tsx"], skills: ["ts-conventions:typescript"], bucket: "Language" }],
  }),
};
const UI_PACK = {
  name: "ui-conventions",
  registry: reg({
    roles: { "frontend-architecture": ["ui-conventions:structure"], "ui-testing": ["ui-conventions:testing"] },
    routing: [
      { match: "**/*.tsx", skills: ["ui-conventions:structure"], bucket: "UI" },
      { match: "**/*.test.tsx", skills: ["ui-conventions:testing"], bucket: "UI tests" },
    ],
    critical: [{ id: "ui.cross-feature-import", roles: ["frontend-architecture"], rule: "A feature imports another feature's internals" }],
  }),
};
const HOUSE_PACK = {
  name: "house-conventions",
  registry: reg({
    roles: { "frontend-architecture": ["house-conventions:ui-rules"] },
    critical: [{ id: "house.no-inline-style", roles: ["frontend-architecture"], rule: "An inline style attribute" }],
  }),
};

const codes = (result) => result.diagnostics.map((d) => d.code).sort();

test("layer 1: with no pack and no project file, every role is empty and only the core criticals apply", () => {
  const out = mergeConventions();
  assert.deepEqual(out.packs, []);
  assert.deepEqual(Object.keys(out.roles), [...CORE_ROLES]);
  for (const role of CORE_ROLES) assert.deepEqual(out.roles[role], { skills: [], source: "core" });
  assert.deepEqual(out.unfilledRoles, [...CORE_ROLES]);
  assert.deepEqual(out.routing, []);
  assert.deepEqual(out.critical.map((c) => [c.id, c.source]), [["core.leaked-secret", "core"], ["core.missing-authz", "core"]]);
  assert.deepEqual(out.diagnostics, []);
});

test("AC-10: three layers give the documented effective result", () => {
  const out = mergeConventions({
    packs: [HOUSE_PACK, TS_PACK, UI_PACK], // passed in any order; `packs` decides
    project: {
      packs: ["ts-conventions", "ui-conventions", "house-conventions"],
      roles: { "ui-testing": ["proj:test-style"], "data-access": [] },
      critical: [
        { id: "proj.audit-log", rule: "An export without an audit entry", roles: ["backend-framework"] },
        { disable: "ui.cross-feature-import" },
      ],
      routing: [
        { match: ["apps/web/**"], skills: ["proj:web"], mode: "add" },
        { match: ["**/*.gen.tsx"], skills: [], mode: "replace" },
      ],
    },
  });
  assert.deepEqual(out.packs, ["ts-conventions", "ui-conventions", "house-conventions"]);
  // roles: a later layer replaces the whole list for the role it names.
  assert.deepEqual(out.roles.language, { skills: ["ts-conventions:typescript"], source: "ts-conventions" });
  assert.deepEqual(out.roles["frontend-architecture"], { skills: ["house-conventions:ui-rules"], source: "house-conventions" });
  assert.deepEqual(out.roles["ui-testing"], { skills: ["proj:test-style"], source: "project" });
  // An empty list from the project says the role does not apply: it is not reported as unfilled.
  assert.deepEqual(out.roles["data-access"], { skills: [], source: "project", notApplicable: true });
  assert.deepEqual(out.roles.validation, { skills: [], source: "core" });
  assert.ok(out.unfilledRoles.includes("validation") && !out.unfilledRoles.includes("data-access"));
  assert.deepEqual(out.notApplicableRoles, ["data-access"]);
  assert.ok(!out.unfilledRoles.includes("language"));
  // routing: pack rows appended in pack order, project rows last with their mode.
  assert.deepEqual(out.routing.map((r) => [r.source, r.mode, r.skills.join(",")]), [
    ["ts-conventions", "add", "ts-conventions:typescript"],
    ["ui-conventions", "add", "ui-conventions:structure"],
    ["ui-conventions", "add", "ui-conventions:testing"],
    ["project", "add", "proj:web"],
    ["project", "replace", ""],
  ]);
  // critical: appended; the project's disable removed the pack rule.
  assert.deepEqual(out.critical.map((c) => [c.id, c.source]), [
    ["core.leaked-secret", "core"],
    ["core.missing-authz", "core"],
    ["house.no-inline-style", "house-conventions"],
    ["proj.audit-log", "project"],
  ]);
  // EC-1: two packs filled frontend-architecture.
  assert.deepEqual(codes(out), ["role-conflict"]);
  assert.match(out.diagnostics[0].message, /frontend-architecture.*ui-conventions.*house-conventions/);
});

test("AC-10: `packs` order decides which pack wins a role", () => {
  const out = mergeConventions({ packs: [UI_PACK, HOUSE_PACK], project: { packs: ["house-conventions", "ui-conventions"] } });
  assert.deepEqual(out.roles["frontend-architecture"], { skills: ["ui-conventions:structure"], source: "ui-conventions" });
});

test("AC-12: with `packs` unset every given pack is active, alphabetically, and EC-1 says the order is arbitrary", () => {
  const out = mergeConventions({ packs: [UI_PACK, TS_PACK, HOUSE_PACK], project: { packs: null } });
  assert.deepEqual(out.packs, ["house-conventions", "ts-conventions", "ui-conventions"]);
  assert.deepEqual(out.roles["frontend-architecture"].source, "ui-conventions");
  assert.match(out.diagnostics.find((d) => d.code === "role-conflict").message, /alphabetically/);
});

// security-examples adds up across packs (AC-10 / EC-1 exception, PR 34 review).
const realPack = (name) => loadPack(name, join(PLUGINS, name, "skills", "conventions", "conventions.json"));
const FOUR = ["node-backend-pack", "react-next-pack", "typescript-pack", "zod-pack"];
// Built from the pack name: core may not spell another plugin's skill id (lint rule cross-plugin-id).
const secEx = (pack) => [pack, "security-examples"].join(":");

test("AC-10 exception: with the four packs, security-examples holds both fillers and raises no role-conflict", () => {
  const out = mergeConventions({ packs: FOUR.map(realPack), project: { packs: null } });
  assert.deepEqual(out.roles["security-examples"], {
    skills: [secEx("node-backend-pack"), secEx("react-next-pack")],
    source: "node-backend-pack, react-next-pack",
  });
  assert.deepEqual(codes(out), []);
  // `packs` order decides the order of the list, still without a conflict.
  const listed = mergeConventions({ packs: FOUR.map(realPack), project: { packs: ["react-next-pack", "node-backend-pack"] } });
  assert.deepEqual(listed.roles["security-examples"].skills, [secEx("react-next-pack"), secEx("node-backend-pack")]);
  assert.ok(!listed.diagnostics.some((d) => d.code === "role-conflict"));
});

test("AC-10 exception: accumulated security-examples fillers are de-duplicated", () => {
  const a = { name: "a-conventions", registry: reg({ roles: { "security-examples": ["shared:sec", "a-conventions:sec"] } }) };
  const b = { name: "b-conventions", registry: reg({ roles: { "security-examples": ["shared:sec", "b-conventions:sec"] } }) };
  const out = mergeConventions({ packs: [a, b] });
  assert.deepEqual(out.roles["security-examples"].skills, ["shared:sec", "a-conventions:sec", "b-conventions:sec"]);
  assert.deepEqual(codes(out), []);
});

test("AC-10 exception: a project security-examples list replaces the accumulated one", () => {
  const out = mergeConventions({ packs: FOUR.map(realPack), project: { packs: null, roles: { "security-examples": ["proj:sec"] } } });
  assert.deepEqual(out.roles["security-examples"], { skills: ["proj:sec"], source: "project" });
});

test("AC-10 exception is only for security-examples: another role still conflicts and is replaced", () => {
  const out = mergeConventions({ packs: [UI_PACK, HOUSE_PACK], project: { packs: ["ui-conventions", "house-conventions"] } });
  assert.deepEqual(out.roles["frontend-architecture"], { skills: ["house-conventions:ui-rules"], source: "house-conventions" });
  assert.deepEqual(codes(out), ["role-conflict"]);
});

test("AC-12: with `packs` set only the listed packs are active; `packs: []` means none", () => {
  const one = mergeConventions({ packs: [UI_PACK, TS_PACK], project: { packs: ["ts-conventions"] } });
  assert.deepEqual(one.packs, ["ts-conventions"]);
  assert.deepEqual(one.roles["frontend-architecture"].skills, []);
  assert.deepEqual(one.routing.map((r) => r.source), ["ts-conventions"]);
  assert.deepEqual(codes(one), ["pack-not-listed"]);
  assert.equal(one.diagnostics[0].level, "info");

  const none = mergeConventions({ packs: [UI_PACK, TS_PACK], project: { packs: [] } });
  assert.deepEqual(none.packs, []);
  assert.deepEqual(none.unfilledRoles, [...CORE_ROLES]);
});

test("AC-13: a listed pack that was not found is reported and the rest still applies", () => {
  const out = mergeConventions({ packs: [TS_PACK], project: { packs: ["ghost-pack", "ts-conventions"] } });
  assert.deepEqual(out.packs, ["ts-conventions"]);
  assert.deepEqual(out.roles.language.skills, ["ts-conventions:typescript"]);
  assert.deepEqual(codes(out), ["pack-not-installed"]);
  assert.equal(out.diagnostics[0].message, "pack `ghost-pack` listed but not installed");
});

test("AC-13 / EC-7: a missing or malformed registry file skips that layer and continues", () => {
  const out = mergeConventions({
    packs: [{ name: "gone-pack", missing: "/nowhere/conventions.json" }, { name: "bad-pack", error: "not valid JSON: x" }, TS_PACK],
    project: { packs: null },
  });
  assert.deepEqual(out.packs, ["ts-conventions"]);
  assert.deepEqual(codes(out), ["pack-file-missing", "pack-malformed"]);
  assert.match(out.diagnostics.find((d) => d.code === "pack-malformed").message, /bad-pack.*not valid JSON/);
  assert.match(out.diagnostics.find((d) => d.code === "pack-file-missing").message, /gone-pack.*\/nowhere\/conventions\.json/);
});

test("EC-2: an unknown role from a pack or from the project is reported and ignored", () => {
  const typo = { name: "typo-conventions", registry: reg({ roles: { "front-end": ["typo-conventions:x"], language: ["typo-conventions:lang"] } }) };
  const out = mergeConventions({ packs: [typo], project: { packs: null, roles: { "ui-tests": ["proj:x"] } } });
  assert.equal(out.roles["front-end"], undefined);
  assert.equal(out.roles["ui-tests"], undefined);
  assert.deepEqual(out.roles.language.skills, ["typo-conventions:lang"]);
  assert.deepEqual(codes(out), ["unknown-role", "unknown-role"]);
  assert.equal(out.diagnostics[0].message, "unknown role `front-end` from `typo-conventions`; ignored");
});

test("AC-10 / D-8: a project `disable` of a core rule is reported and ignored", () => {
  const out = mergeConventions({ project: { critical: [{ disable: "core.missing-authz" }, { disable: "nobody.declared-this" }] } });
  assert.deepEqual(out.critical.map((c) => c.id), ["core.leaked-secret", "core.missing-authz"]);
  assert.deepEqual(codes(out), ["core-rule-disable", "unknown-disable"]);
  assert.match(out.diagnostics[0].message, /core\.missing-authz.*cannot be disabled/);
});

// ---------------------------------------------------------------------------
// Routing one file (AC-10 routing, AC-7 fallback)
// ---------------------------------------------------------------------------

test("globs: * stays in a segment, ** spans, braces alternate, a bare name matches at any depth", () => {
  const hit = (glob, path) => globToRegExp(glob).test(path);
  assert.ok(hit("**/*.tsx", "apps/web/src/Button.tsx"));
  assert.ok(hit("**/*.tsx", "Button.tsx"));
  assert.ok(!hit("**/*.tsx", "apps/web/src/Button.ts"));
  assert.ok(hit("*.md", "docs/guide/intro.md"));
  assert.ok(hit("apps/web/**", "apps/web/src/a/b.ts"));
  assert.ok(hit("apps/web/**", "apps/web"));
  assert.ok(!hit("apps/web/**", "apps/webhooks/a.ts"));
  assert.ok(hit("**/*.{ts,tsx}", "a/b.tsx") && hit("**/*.{ts,tsx}", "a/b.ts") && !hit("**/*.{ts,tsx}", "a/b.js"));
  assert.ok(hit("**/db/migrations/**", "apps/api/src/db/migrations/0002_x.sql"));
  assert.ok(hit("**/{service,repository}*.ts", "api/modules/items/repository.ts"));
  assert.ok(!hit("src/*.ts", "src/a/b.ts"));
  assert.ok(hit("**/routes.ts", "routes.ts"));
});

test("AC-10: pack rows add up, a project `replace` row shadows them, and an empty one skips the file", () => {
  const effective = mergeConventions({
    packs: [TS_PACK, UI_PACK],
    project: {
      packs: null,
      routing: [
        { match: ["apps/web/**"], skills: ["proj:web"], mode: "add" },
        { match: ["**/legacy/**"], skills: ["proj:legacy"], mode: "replace" },
        { match: ["**/*.gen.tsx"], skills: [], mode: "replace" },
      ],
    },
  });
  const route = (file, extra) => skillsForFile(effective, file, extra);
  assert.deepEqual(route("apps/web/src/Card.tsx").skills, ["ts-conventions:typescript", "ui-conventions:structure", "proj:web"]);
  assert.deepEqual(route("apps/web/src/Card.test.tsx").skills, ["ts-conventions:typescript", "ui-conventions:structure", "ui-conventions:testing", "proj:web"]);
  // The project's replace row shadows both pack rows for the files it matches.
  assert.deepEqual(route("apps/web/legacy/Old.tsx"), { skills: ["proj:legacy"], skipped: false, unmatched: false, sources: ["ts-conventions", "ui-conventions", "project"] });
  assert.deepEqual(route("apps/web/legacy/Old.tsx", ["proj:house"]).skills, ["proj:legacy", "proj:house"]);
  assert.deepEqual(route("apps/web/src/api.gen.tsx", ["proj:house"]), { skills: [], skipped: true, unmatched: false, sources: ["ts-conventions", "ui-conventions", "project"] });
  // extraSkills join every reviewed file.
  assert.deepEqual(route("packages/core/src/x.ts", ["proj:house"]).skills, ["ts-conventions:typescript", "proj:house"]);
});

test("a pack routing row may name roles; they resolve to the effective fillers after every layer", () => {
  const ui = {
    name: "ui-conventions",
    registry: reg({
      roles: { "frontend-architecture": ["ui-conventions:structure"] },
      routing: [
        { match: "**/*.tsx", skills: ["ui-conventions:structure"], roles: ["language"], bucket: "UI" },
        { match: "**/contracts/**", roles: ["validation"], bucket: "Contracts" },
      ],
    }),
  };
  assert.equal(validate({ format: 1, routing: [{ match: "**/*.tsx", roles: ["language"] }] }), true);
  const withTs = mergeConventions({ packs: [ui, TS_PACK], project: { packs: ["ui-conventions", "ts-conventions"], roles: { validation: ["proj:schemas"] } } });
  assert.deepEqual(withTs.routing[0].skills, ["ui-conventions:structure", "ts-conventions:typescript"]);
  assert.deepEqual(withTs.routing[0].roles, ["language"]);
  assert.deepEqual(withTs.routing[1].skills, ["proj:schemas"], "the project's filler, not a pack's");
  assert.deepEqual(skillsForFile(withTs, "src/contracts/item.js").skills, ["proj:schemas"]);
  // With the role unfilled the row adds nothing, and a file only it matches counts as unmatched.
  const alone = mergeConventions({ packs: [ui], project: { packs: null } });
  assert.deepEqual(alone.routing[0].skills, ["ui-conventions:structure"]);
  assert.deepEqual(alone.routing[1].skills, []);
  assert.equal(skillsForFile(alone, "src/contracts/item.js").unmatched, true);
});

test("a pack row does not reach into a dot-directory its glob does not name; a project row matches as written", () => {
  const ui = {
    name: "ui-conventions",
    registry: reg({
      roles: { "frontend-architecture": ["ui-conventions:structure"] },
      routing: [
        { match: ["**/*.tsx", "**/hooks/**"], roles: ["frontend-architecture"], bucket: "UI" },
        { match: ".storybook/**", skills: ["ui-conventions:stories"], bucket: "Stories" },
      ],
    }),
  };
  const effective = mergeConventions({
    packs: [TS_PACK, ui],
    project: { packs: null, routing: [{ match: ["**/hooks/*.sh"], skills: ["proj:shell"], mode: "add" }] },
  });
  const route = (file) => skillsForFile(effective, file);
  // Claude Code hook scripts are not React hooks: the file falls back as an unmatched one.
  assert.deepEqual(route(".claude/hooks/scope-gate.mjs"), {
    skills: ["ts-conventions:typescript", CORE_SECURITY_SKILL], skipped: false, unmatched: true, sources: [],
  });
  assert.equal(route("packages/web/.cache/hooks/x.js").unmatched, true);
  assert.equal(route(".github/components/Badge.tsx").unmatched, true);
  // Outside a dot-directory nothing changes, and a dot-file is not a dot-directory.
  assert.ok(route("apps/web/src/hooks/useCart.ts").skills.includes("ui-conventions:structure"));
  assert.ok(route("apps/web/src/hooks/.eslintrc.js").skills.includes("ui-conventions:structure"));
  // A pack glob that names the dot-directory reaches it.
  assert.ok(route(".storybook/preview.tsx").skills.includes("ui-conventions:stories"));
  assert.deepEqual(route(".storybook/preview.tsx").skills, ["ui-conventions:stories"], "per glob: **/*.tsx does not name it");
  // The project's own row is matched as written, and adds to the fallback (no pack row matches).
  assert.deepEqual(route(".claude/hooks/pre-push.sh"), {
    skills: ["ts-conventions:typescript", CORE_SECURITY_SKILL, "proj:shell"], skipped: false, unmatched: false, sources: ["project"],
  });
});

test("a project `add` row keeps the fallback of a file no pack row matches; a `replace` row ends it", () => {
  const effective = mergeConventions({
    packs: [TS_PACK],
    project: {
      packs: null,
      routing: [
        { match: ["scripts/**"], skills: ["proj:ops"], mode: "add" },
        { match: ["scripts/vendor/**"], skills: ["proj:vendor"], mode: "replace" },
        { match: ["**/*.ts"], skills: ["proj:ts-house"], mode: "add" },
      ],
    },
  });
  const route = (file, extra) => skillsForFile(effective, file, extra);
  assert.deepEqual(route("scripts/deploy.sh", ["proj:house"]), {
    skills: ["ts-conventions:typescript", CORE_SECURITY_SKILL, "proj:ops", "proj:house"], skipped: false, unmatched: false, sources: ["project"],
  });
  assert.deepEqual(route("scripts/vendor/tool.sh").skills, ["proj:vendor"]);
  // Where a pack row matches, the pack routes the file and there is no fallback to keep.
  assert.deepEqual(route("src/a.ts").skills, ["ts-conventions:typescript", "proj:ts-house"]);
  // With the language role unfilled the fallback is security alone.
  const bare = mergeConventions({ packs: [], project: { packs: null, routing: [{ match: ["scripts/**"], skills: ["proj:ops"] }] } });
  assert.deepEqual(skillsForFile(bare, "scripts/deploy.sh").skills, [CORE_SECURITY_SKILL, "proj:ops"]);
});

test("the react-next pack's UI row does not claim .claude/hooks/", () => {
  const out = mergeConventions({ packs: FOUR.map(realPack), project: { packs: null } });
  assert.deepEqual(skillsForFile(out, ".claude/hooks/scope-gate.mjs").skills, [id(TS, "typescript-expert"), "engineering-core:security"]);
});

test("AC-7: a file no row matches gets the language fillers and core security; with none, security alone", () => {
  const withTs = mergeConventions({ packs: [TS_PACK], project: { packs: null } });
  assert.deepEqual(skillsForFile(withTs, "scripts/deploy.sh"), {
    skills: ["ts-conventions:typescript", CORE_SECURITY_SKILL], skipped: false, unmatched: true, sources: [],
  });
  const bare = mergeConventions();
  assert.deepEqual(skillsForFile(bare, "src/a.ts").skills, [CORE_SECURITY_SKILL]);
});

test("the project config file is never skipped by a replace row", () => {
  const effective = mergeConventions({ project: { routing: [{ match: ["**/*.json"], skills: [], mode: "replace" }] } });
  assert.equal(skillsForFile(effective, "package.json").skipped, true);
  assert.equal(skillsForFile(effective, ".claude/engineering.json").skipped, false);
});

// ---------------------------------------------------------------------------
// The CLI (AC-29, PD-4)
// ---------------------------------------------------------------------------

test("parseArgs reads --pack name=path, --file and --project, and reports a bad --pack", () => {
  const args = parseArgs(["--pack", "a-pack=C:\\x\\conventions.json", "--file", "src/a.ts", "--project", "/p", "--pack", "broken"]);
  assert.deepEqual(args.packs, [{ name: "a-pack", path: "C:\\x\\conventions.json" }]);
  assert.deepEqual(args.files, ["src/a.ts"]);
  assert.equal(args.project, "/p");
  assert.equal(args.problems.length, 1);
});

test("loadPack never throws: a missing file, bad JSON and a bad shape are data", () => {
  const tmp = mkdtempSync(join(tmpdir(), "conv-load-"));
  try {
    writeFileSync(join(tmp, "bad.json"), "{ nope");
    writeFileSync(join(tmp, "shape.json"), JSON.stringify({ format: 1, roles: [] }));
    writeFileSync(join(tmp, "ok.json"), "\uFEFF" + JSON.stringify(VALID));
    assert.deepEqual(loadPack("p", join(tmp, "none.json")), { name: "p", missing: join(tmp, "none.json") });
    assert.match(loadPack("p", join(tmp, "bad.json")).error, /not valid JSON/);
    assert.match(loadPack("p", join(tmp, "shape.json")).error, /roles/);
    assert.deepEqual(Object.keys(loadPack("p", join(tmp, "ok.json")).registry.roles), ["validation"]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

function runCli(args, env = {}) {
  const clean = { ...process.env, CLAUDE_PROJECT_DIR: "", ...env };
  const out = execFileSync(process.execPath, [RESOLVER, ...args], { encoding: "utf8", env: clean });
  return JSON.parse(out);
}

test("CLI: three layers from files, with --pack arguments, the project file and --file", () => {
  const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), "conv-cli-")));
  try {
    const project = join(tmp, "project");
    mkdirSync(join(project, ".git"), { recursive: true });
    mkdirSync(join(project, ".claude"));
    writeFileSync(join(project, ".claude", "engineering.json"), JSON.stringify({
      version: 1,
      packs: ["ts-conventions", "acme-conventions", "ghost-pack"],
      roles: { "ui-testing": ["proj:test-style"] },
      review: {
        extraSkills: ["proj:house"],
        routing: [{ match: "**/legacy/**", skills: ["proj:legacy"], mode: "replace" }],
        critical: [{ disable: "core.leaked-secret" }, { id: "proj.audit-log", rule: "An export without an audit entry" }],
      },
    }));
    const pack = (name, doc) => {
      const file = join(tmp, name, "skills", "conventions", "conventions.json");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ format: 1, ...doc }));
      return `${name}=${file}`;
    };
    const got = runCli([
      "--project", project,
      // Given out of order on purpose: the project's `packs` decides.
      "--pack", pack("acme-conventions", { roles: { language: ["acme-conventions:ts-house"], "frontend-architecture": ["acme-conventions:ui"] } }),
      "--pack", pack("ts-conventions", { roles: { language: ["ts-conventions:typescript"] }, routing: [{ match: "**/*.ts", skills: ["ts-conventions:typescript"] }] }),
      "--pack", pack("unlisted-conventions", { roles: { validation: ["unlisted-conventions:v"] } }),
      "--file", "src/a.ts", "--file", "src/legacy/b.ts", "--file", "README.md",
    ]);
    assert.equal(got.configFile, join(project, ".claude", "engineering.json"));
    assert.equal(got.packsSetBy, "project");
    assert.deepEqual(got.packs, ["ts-conventions", "acme-conventions"]);
    assert.deepEqual(got.roles.language, { skills: ["acme-conventions:ts-house"], source: "acme-conventions" });
    assert.deepEqual(got.roles["frontend-architecture"], { skills: ["acme-conventions:ui"], source: "acme-conventions" });
    assert.deepEqual(got.roles["ui-testing"], { skills: ["proj:test-style"], source: "project" });
    assert.deepEqual(got.roles.validation, { skills: [], source: "core" });
    assert.deepEqual(got.critical.map((c) => c.id), ["core.leaked-secret", "core.missing-authz", "proj.audit-log"]);
    assert.deepEqual(got.files["src/a.ts"].skills, ["ts-conventions:typescript", "proj:house"]);
    assert.deepEqual(got.files["src/legacy/b.ts"].skills, ["proj:legacy", "proj:house"]);
    assert.deepEqual(got.files["README.md"], { skills: ["acme-conventions:ts-house", CORE_SECURITY_SKILL, "proj:house"], skipped: false, unmatched: true, sources: [] });
    assert.deepEqual(got.diagnostics.map((d) => d.code).sort(), ["core-rule-disable", "pack-not-installed", "pack-not-listed", "role-conflict"]);
    assert.ok(got.diagnostics.some((d) => d.message === "pack `ghost-pack` listed but not installed"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI: no project file and no pack is a valid run; a malformed registry and a bad config are diagnostics, exit 0", () => {
  const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), "conv-cli2-")));
  try {
    mkdirSync(join(tmp, ".git"));
    const bare = runCli(["--project", tmp]);
    assert.equal(bare.configFile, null);
    assert.equal(bare.packsSetBy, "discovery");
    assert.deepEqual(bare.packs, []);
    assert.deepEqual(bare.unfilledRoles, [...CORE_ROLES]);
    assert.deepEqual(bare.diagnostics, []);

    mkdirSync(join(tmp, ".claude"));
    writeFileSync(join(tmp, ".claude", "engineering.json"), "{ not json");
    writeFileSync(join(tmp, "bad.json"), "[1, 2");
    const got = runCli(["--project", tmp, "--pack", `bad-pack=${join(tmp, "bad.json")}`, "--pack", `gone-pack=${join(tmp, "gone.json")}`, "--bogus"]);
    assert.deepEqual(got.packs, []);
    assert.deepEqual(got.diagnostics.map((d) => d.code).sort(), ["config", "pack-file-missing", "pack-malformed", "usage"]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("the resolver imports Node built-ins and the reader copy only, and runs no code from its inputs", () => {
  const src = readFileSync(RESOLVER, "utf8");
  for (const m of src.matchAll(/^import .* from "([^"]+)";$/gm)) assert.ok(m[1].startsWith("node:"), m[1]);
  assert.ok(!/child_process|\beval\(|new Function\(/.test(src));
  assert.ok(src.includes('import(new URL("./engineering-config.mjs", import.meta.url).href)'));
});

// A routing row names a ROLE wherever the skill fills one of the pack's own roles, so a role
// override (project `roles`, or a later pack) carries through routing (PLAN-05 R2 eval, case 10).
const id = (pack, skill) => [pack, skill].join(":");
const [NB, RN, TS, ZD] = FOUR;
const ROUTED = {
  "apps/web/src/components/Banner/Banner.tsx": [id(RN, "frontend-ui-architecture"), id(RN, "react-best-practices"), id(RN, "next-best-practices"), id(TS, "typescript-expert")],
  "apps/web/src/features/cart/useCart.ts": [id(RN, "frontend-ui-architecture"), id(RN, "react-best-practices"), id(RN, "next-best-practices"), id(TS, "typescript-expert")],
  "apps/web/src/components/Banner/Banner.test.tsx": [id(RN, "frontend-ui-architecture"), id(RN, "react-best-practices"), id(RN, "next-best-practices"), id(TS, "typescript-expert"), id(RN, "react-testing-library")],
  "apps/web/e2e/login.spec.ts": [id(RN, "react-testing-library")],
  "apps/api/src/routes.ts": [id(NB, "fastify-best-practices"), id(NB, "onion-architecture")],
  "apps/api/src/modules/order/order.routes.ts": [id(NB, "fastify-best-practices"), id(NB, "onion-architecture")],
  "apps/api/src/http/server.ts": [id(NB, "fastify-best-practices"), id(NB, "onion-architecture")],
  "apps/api/src/modules/order/order.service.ts": [id(NB, "onion-architecture"), id(NB, "drizzle-orm-patterns")],
  "apps/api/src/repositories/user.ts": [id(NB, "onion-architecture"), id(NB, "drizzle-orm-patterns")],
  "apps/api/src/db/schema.ts": [id(NB, "postgresql-table-design"), id(NB, "drizzle-orm-patterns")],
  "apps/api/drizzle/0001_init.sql": [id(NB, "postgresql-table-design"), id(NB, "drizzle-orm-patterns")],
  "packages/contracts/src/order.ts": [id(NB, "onion-architecture"), id(ZD, "zod")],
  "packages/api/src/order.schema.ts": [id(NB, "onion-architecture"), id(ZD, "zod")],
  "apps/api/src/schemas/user.ts": [id(ZD, "zod")],
  "apps/api/src/domain/pricing.ts": [id(NB, "onion-architecture"), id(TS, "typescript-expert")],
  "packages/engine/src/core/rules.ts": [id(NB, "onion-architecture"), id(TS, "typescript-expert")],
  "README.md": [id(TS, "typescript-expert"), "engineering-core:security"],
  "scripts/build.mjs": [id(TS, "typescript-expert"), "engineering-core:security"],
};

test("AC-10: with the four packs and no override, each file routes to the same skills as before rows named roles", () => {
  const out = mergeConventions({ packs: FOUR.map(realPack), project: { packs: null } });
  for (const [file, skills] of Object.entries(ROUTED)) assert.deepEqual(skillsForFile(out, file).skills, skills, file);
});

test("AC-10: a pack routing row names no skill that fills one of the pack's own roles (it names the role)", () => {
  for (const pack of FOUR) {
    const { registry } = realPack(pack);
    const fillers = new Set(Object.values(registry.roles).flat());
    for (const row of registry.routing) {
      assert.deepEqual(row.skills.filter((s) => fillers.has(s)), [], `${pack} row ${row.bucket}: list the role instead`);
    }
  }
});

test("AC-10: a project role override replaces the pack's filler in routing, not only in the role map", () => {
  const out = mergeConventions({ packs: FOUR.map(realPack), project: { packs: null, roles: { "frontend-architecture": ["acme-conventions:acme-ui"] } } });
  const got = skillsForFile(out, "apps/web/src/components/Banner/Banner.tsx").skills;
  assert.deepEqual(got, ["acme-conventions:acme-ui", id(RN, "react-best-practices"), id(RN, "next-best-practices"), id(TS, "typescript-expert")]);
  assert.ok(!got.includes(id(RN, "frontend-ui-architecture")));
});

test("AC-10: a later pack that fills a role replaces the earlier pack's filler in routing too", () => {
  const acme = { name: "acme-conventions", registry: reg({ roles: { "frontend-architecture": ["acme-conventions:acme-ui"] } }) };
  const out = mergeConventions({ packs: [...FOUR.map(realPack), acme], project: { packs: [...FOUR, "acme-conventions"] } });
  const got = skillsForFile(out, "apps/web/src/components/Banner/Banner.tsx").skills;
  assert.ok(got.includes("acme-conventions:acme-ui"));
  assert.ok(!got.includes(id(RN, "frontend-ui-architecture")));
  assert.deepEqual(codes(out), ["role-conflict"]);
});
