// Tests for the gap report, the technology catalogue and the known-packs list (SPEC-06 AC-16,
// AC-17, AC-19, AC-36, AC-37, AC-38, EC-2, EC-3; PLAN-06 PD-7, PD-8, D-15, D-19).
// Run with `npm run test:gap-report` (node --test plugins/engineering-core/scripts/gap-report.test.mjs).
//
// Facts come from JSON fixtures under scripts/fixtures/gap-report/ (the repo-facts collector is
// not needed). The real pack registries of this repository are read by path; pack skill ids
// are never written out here (lint-skills rule `ids`), only pack names.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv";
import { buildGapReport, loadPackExtended, technologyFilesMatch } from "./gap-report.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..", "..");
const PLUGINS = join(REPO, "plugins");
const FIXTURES = join(REPO, "scripts", "fixtures", "gap-report");
const SCRIPT = join(HERE, "gap-report.mjs");
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

const CATALOGUE = readJson(join(HERE, "..", "data", "known-technologies.json"));
const KNOWN_PACKS = readJson(join(HERE, "..", "data", "known-packs.json"));
const FACTS = readJson(join(FIXTURES, "next-gitlab.facts.json"));

const registryPath = (pack) => join(PLUGINS, pack, "skills", "conventions", "conventions.json");
const realPack = (pack) => loadPackExtended(pack, registryPath(pack));
const fixturePack = (name) => loadPackExtended(name, join(FIXTURES, "packs", name, "conventions.json"));
const FRONTEND = ["react-next-pack", "typescript-pack", "zod-pack"];
const frontendPacks = () => FRONTEND.map(realPack);

/** The facts fixture with some dependencies' resolved versions replaced, or added. */
function withDeps(changes, facts = FACTS) {
  const copy = structuredClone(facts);
  const deps = copy.manifests[0].dependencies;
  for (const [name, resolved] of Object.entries(changes)) {
    const at = deps.findIndex((d) => d.name === name);
    if (resolved === undefined) deps.splice(at, 1);
    else if (at === -1) deps.push({ name, range: "*", resolved, group: "dependencies" });
    else deps[at].resolved = resolved;
  }
  return copy;
}

const report = (over = {}) => buildGapReport({
  facts: FACTS, catalogue: CATALOGUE, packs: frontendPacks(), knownPacks: KNOWN_PACKS, config: {}, provenance: {}, acceptedGaps: null, ...over,
});
const ids = (list) => list.map((t) => t.id);

// ---------------------------------------------------------------------------
// The catalogue (AC-36)
// ---------------------------------------------------------------------------

test("AC-36: the catalogue validates against its schema, ids are unique, and it holds the required technologies", () => {
  const schema = readJson(join(REPO, "schemas", "known-technologies.schema.json"));
  const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);
  assert.equal(validate(CATALOGUE), true, JSON.stringify(validate.errors));
  const all = ids(CATALOGUE.technologies);
  assert.equal(new Set(all).size, all.length, "ids are unique");
  for (const id of ["typescript", "zod", "react", "next", "react-testing-library", "fastify", "drizzle", "postgres", "express", "mongodb",
    "storybook", "msw", "playwright", "cypress", "vitest", "jest", "graphql-codegen", "react-hook-form", "prisma", "tanstack-query", "tailwindcss"]) {
    assert.ok(all.includes(id), id);
  }
  const deps = CATALOGUE.technologies.flatMap((t) => t.dependencies);
  assert.equal(new Set(deps).size, deps.length, "a dependency belongs to one technology");
});

test("AC-36: the schema rejects a malformed catalogue entry", () => {
  const validate = new Ajv({ allErrors: true, strict: false }).compile(readJson(join(REPO, "schemas", "known-technologies.schema.json")));
  const entry = { id: "x", name: "X", category: "testing", dependencies: ["x"], files: [] };
  assert.equal(validate({ technologies: [entry] }), true);
  for (const bad of [
    { ...entry, id: "Not Kebab" },
    { ...entry, dependencies: [], files: [] },
    { ...entry, extra: 1 },
    (({ category, ...rest }) => rest)(entry),
  ]) assert.equal(validate({ technologies: [bad] }), false, JSON.stringify(bad));
});

// ---------------------------------------------------------------------------
// File matching
// ---------------------------------------------------------------------------

test("files patterns match by pattern, by name at any depth, and directories only as directories", () => {
  assert.ok(technologyFilesMatch("playwright.config.*", { path: "apps/web/playwright.config.ts" }));
  assert.ok(technologyFilesMatch("codegen.{ts,yml,yaml}", { path: "codegen.yml" }));
  assert.ok(technologyFilesMatch(".storybook/", { path: "apps/web/.storybook/" }));
  assert.ok(!technologyFilesMatch(".storybook/", { path: ".storybook" }), "a file is not the directory");
  assert.ok(!technologyFilesMatch("codegen.{ts,yml,yaml}", { path: "codegen.json" }));
  assert.ok(technologyFilesMatch("anything", { path: "x", pattern: "anything" }), "the collector's own pattern");
});

// ---------------------------------------------------------------------------
// The next-gitlab fixture (AC-19)
// ---------------------------------------------------------------------------

test("AC-19: the next-gitlab fixture with the three frontend packs active lists exactly the five gaps", () => {
  const out = report();
  assert.deepEqual(out.activePacks, FRONTEND);
  assert.deepEqual(ids(out.detected), ["graphql-codegen", "msw", "next", "playwright", "react", "react-hook-form", "storybook", "typescript", "zod"]);
  assert.deepEqual(ids(out.covered), ["next", "react", "typescript", "zod"]);
  assert.deepEqual(out.covered.find((c) => c.id === "zod").by, [{ kind: "pack", name: "zod-pack" }]);
  assert.deepEqual(ids(out.gaps), ["graphql-codegen", "msw", "playwright", "react-hook-form", "storybook"]);
  assert.deepEqual(out.gaps.find((g) => g.id === "storybook").evidence.dependencies, ["@storybook/nextjs", "storybook"]);
  assert.deepEqual(out.gaps.find((g) => g.id === "msw").evidence, { dependencies: ["msw"], files: [] });
  // Uncatalogued utilities are counted, never listed: clsx, date-fns, lodash-es, @types/node, @types/react.
  assert.equal(out.unclassifiedCount, 5);
  for (const name of ["clsx", "date-fns", "lodash-es"]) assert.ok(!JSON.stringify(out.gaps).includes(name), name);
  assert.deepEqual(out.packsWithoutCovers, []);
  assert.deepEqual(out.targetMismatches, [], "next 15, react 19 and zod 4 are all targeted");
  assert.deepEqual(out.accepted, []);
  assert.deepEqual(out.removableAccepted, []);
  assert.deepEqual(out.routedWithoutProvenance, []);
  assert.deepEqual(out.diagnostics.filter((d) => d.level !== "info"), []);
});

test("D-15: each evidence file carries the skills that review it today; playwright.config.ts falls back", () => {
  const out = report();
  const playwright = out.gaps.find((g) => g.id === "playwright").evidence;
  assert.deepEqual(playwright.dependencies, ["@playwright/test"]);
  assert.equal(playwright.files.length, 1);
  const file = playwright.files[0];
  assert.equal(file.path, "playwright.config.ts");
  assert.equal(file.fallback, true);
  assert.ok(file.reviewedBy.includes("engineering-core:security"));
  // The `language` filler (the typescript pack's skill) reviews it, as the resolver's --file says.
  assert.ok(file.reviewedBy.some((s) => s.startsWith("typescript-pack" + ":")), JSON.stringify(file.reviewedBy));
  assert.equal(out.gaps.find((g) => g.id === "storybook").evidence.files[0].path, ".storybook/");
});

test("D-15: a routing row that reviews the evidence file is reported, not the fallback", () => {
  const out = report({ config: { "review.routing": [{ match: ["playwright.config.*"], skills: ["e2e-review"], mode: "add" }], "review.extraSkills": ["house-style"] } });
  const file = out.gaps.find((g) => g.id === "playwright").evidence.files[0];
  assert.equal(file.fallback, false);
  // A project `add` row adds to the fallback's skills; it does not take them away.
  assert.ok(file.reviewedBy.includes("engineering-core:security"));
  assert.ok(file.reviewedBy.some((s) => s.startsWith("typescript-pack" + ":")), JSON.stringify(file.reviewedBy));
  assert.deepEqual(file.reviewedBy.slice(-2), ["e2e-review", "house-style"]);
  // Neither project skill has a provenance record.
  assert.deepEqual(out.routedWithoutProvenance, ["e2e-review", "house-style"]);
  assert.equal(out.gaps.length, 5, "a routed skill without a record covers nothing");
});

test("AC-19: a routed project skill whose provenance targets name a technology's dependency covers it", () => {
  const out = report({
    config: { "review.extraSkills": ["storybook-stories"], "review.routing": [{ match: "e2e/**", skills: ["playwright-e2e"] }] },
    provenance: {
      "storybook-stories": { kind: "adopted", status: "approved", targets: { storybook: [8] } },
      "playwright-e2e": { kind: "drafted", status: "approved", targets: { "@playwright/test": [1] } },
      "unrouted-skill": { kind: "adopted", status: "approved", targets: { msw: [2] } },
    },
  });
  assert.deepEqual(ids(out.gaps), ["graphql-codegen", "msw", "react-hook-form"], "an unrouted skill covers nothing");
  assert.deepEqual(out.covered.find((c) => c.id === "storybook").by, [{ kind: "skill", name: "storybook-stories" }]);
  assert.deepEqual(out.routedWithoutProvenance, []);
  assert.deepEqual(out.targetMismatches, []);
});

test("a plugin skill id in routing is not a project skill: no provenance is expected for it", () => {
  const out = report({ config: { "review.extraSkills": ["engineering-core:security"] } });
  assert.deepEqual(out.routedWithoutProvenance, []);
});

// ---------------------------------------------------------------------------
// Active packs: the resolver's rule (PD-7)
// ---------------------------------------------------------------------------

test("PD-7: an installed pack not listed in `packs` covers nothing, but is still recommended as installed", () => {
  const out = report({ config: { packs: ["typescript-pack", "zod-pack"] } });
  assert.deepEqual(out.activePacks, ["typescript-pack", "zod-pack"]);
  assert.ok(ids(out.gaps).includes("next") && ids(out.gaps).includes("react"));
  assert.ok(out.diagnostics.some((d) => d.code === "pack-not-listed" && d.from === "resolver"));
  assert.deepEqual(out.recommendedPacks.map((p) => [p.name, p.installed]), [["react-next-pack", true], ["typescript-pack", true], ["zod-pack", true]]);
});

test("PD-7: `packs: []` leaves every detected technology a gap", () => {
  const out = report({ config: { packs: [] } });
  assert.deepEqual(out.activePacks, []);
  assert.deepEqual(ids(out.gaps), ids(out.detected));
});

// ---------------------------------------------------------------------------
// covers (AC-16) and packs without covers (D-19)
// ---------------------------------------------------------------------------

test("AC-16: a pack's inline covers entry is merged into the catalogue and covered; an unknown id is a diagnostic", () => {
  const facts = withDeps({ "@acme/ui": "3.2.0" });
  const without = buildGapReport({ facts, catalogue: CATALOGUE, packs: frontendPacks(), knownPacks: KNOWN_PACKS });
  const out = buildGapReport({ facts, catalogue: CATALOGUE, packs: [...frontendPacks(), fixturePack("acme-private")], knownPacks: KNOWN_PACKS });
  assert.equal(without.unclassifiedCount, 6);
  assert.equal(out.unclassifiedCount, 5, "@acme/ui is classified by the inline entry");
  const acme = out.detected.find((t) => t.id === "acme-design-system");
  assert.deepEqual(acme, { id: "acme-design-system", name: "Acme design system", category: "ui-library", source: "pack:acme-private", evidence: { dependencies: ["@acme/ui"], files: [] } });
  assert.deepEqual(out.covered.find((c) => c.id === "acme-design-system").by, [{ kind: "pack", name: "acme-private" }]);
  assert.ok(!ids(out.gaps).includes("react-hook-form"), "a string id in covers");
  const unknown = out.diagnostics.filter((d) => d.code === "unknown-covers-id");
  assert.equal(unknown.length, 1);
  assert.match(unknown[0].message, /not-a-technology/);
  assert.equal(unknown[0].pack, "acme-private");
  assert.deepEqual(out.recommendedPacks.find((p) => p.name === "acme-private"), { name: "acme-private", installed: true, matched: { dependencies: ["@acme/ui"], files: [] } });
});

test("AC-16: an inline entry is detected by its files too, and only while its pack is active", () => {
  const facts = structuredClone(FACTS);
  facts.configFiles.push({ path: "packages/ui/acme.config.json", pattern: "acme.config.json" });
  const on = buildGapReport({ facts, catalogue: CATALOGUE, packs: [fixturePack("acme-private")] });
  assert.deepEqual(on.detected.find((t) => t.id === "acme-design-system").evidence.files, ["packages/ui/acme.config.json"]);
  const off = buildGapReport({ facts, catalogue: CATALOGUE, packs: [fixturePack("acme-private")], config: { packs: [] } });
  assert.equal(off.detected.find((t) => t.id === "acme-design-system"), undefined);
});

test("D-19: an active pack with no covers is named; a pack with covers is not", () => {
  const out = report({ packs: [...frontendPacks(), fixturePack("legacy-conventions")] });
  assert.deepEqual(out.packsWithoutCovers, ["legacy-conventions"]);
  assert.equal(out.gaps.length, 5);
  const inactive = report({ packs: [...frontendPacks(), fixturePack("legacy-conventions")], config: { packs: FRONTEND } });
  assert.deepEqual(inactive.packsWithoutCovers, []);
});

// ---------------------------------------------------------------------------
// targets (AC-37, PD-8)
// ---------------------------------------------------------------------------

test("AC-37: zod 3 in the lockfile with the zod pack active is a targets mismatch naming the pack", () => {
  const out = report({ facts: withDeps({ zod: "3.23.8" }) });
  assert.deepEqual(out.targetMismatches, [
    { owner: { kind: "pack", name: "zod-pack" }, dependency: "zod", targets: [4], resolved: "3.23.8", resolvedMajor: 3 },
  ]);
  assert.ok(ids(out.covered).includes("zod"), "a mismatch is not a gap");
});

test("PD-8: a dependency with no resolved version is skipped; an inactive pack's targets are not checked", () => {
  assert.deepEqual(report({ facts: withDeps({ zod: null }) }).targetMismatches, []);
  assert.deepEqual(report({ facts: withDeps({ zod: "3.23.8" }), config: { packs: ["typescript-pack"] } }).targetMismatches, []);
});

test("AC-37: next and react majors outside the pack's targets are reported", () => {
  const out = report({ facts: withDeps({ next: "14.2.3", react: "18.3.1" }) });
  assert.deepEqual(out.targetMismatches.map((m) => [m.owner.name, m.dependency, m.resolvedMajor]), [["react-next-pack", "next", 14], ["react-next-pack", "react", 18]]);
});

test("AC-37: provenance targets of an adopted skill are checked too", () => {
  const out = report({ provenance: { "storybook-stories": { targets: { storybook: [9] } } } });
  assert.deepEqual(out.targetMismatches, [
    { owner: { kind: "skill", name: "storybook-stories" }, dependency: "storybook", targets: [9], resolved: "8.6.4", resolvedMajor: 8 },
  ]);
});

// ---------------------------------------------------------------------------
// Accepted gaps (AC-38)
// ---------------------------------------------------------------------------

test("AC-38: an accepted gap is listed under accepted, not gaps; one no longer detected is removable", () => {
  const out = report({
    acceptedGaps: { accepted: [
      { id: "msw", reason: "mocks are test-only and reviewed by hand", acceptedAt: "2026-12-09" },
      { id: "cypress", reason: "replaced by playwright", acceptedAt: "2026-11-01" },
      { id: "zod", reason: "covered now", acceptedAt: "2026-10-01" },
      { id: "storybook" },
    ] },
  });
  assert.deepEqual(ids(out.gaps), ["graphql-codegen", "playwright", "react-hook-form", "storybook"]);
  assert.deepEqual(out.accepted, [{ id: "msw", name: "Mock Service Worker", reason: "mocks are test-only and reviewed by hand", acceptedAt: "2026-12-09" }]);
  assert.deepEqual(out.removableAccepted, [
    { id: "cypress", reason: "replaced by playwright", acceptedAt: "2026-11-01", why: "not-detected" },
    { id: "zod", reason: "covered now", acceptedAt: "2026-10-01", why: "covered" },
  ]);
  assert.ok(out.diagnostics.some((d) => d.code === "accepted-gap-malformed"), "an entry without a reason");
});

test("AC-38: a malformed accepted-gaps document is a diagnostic, not a failure", () => {
  const out = report({ acceptedGaps: ["msw"] });
  assert.equal(out.gaps.length, 5);
  assert.ok(out.diagnostics.some((d) => d.code === "accepted-gaps-malformed"));
});

// ---------------------------------------------------------------------------
// Pack recommendations (AC-17, AC-18, EC-3) and EC-2
// ---------------------------------------------------------------------------

test("AC-18: with no pack installed, the known-packs list recommends the three frontend packs", () => {
  const out = report({ packs: [] });
  assert.deepEqual(out.recommendedPacks.map((p) => [p.name, p.installed]), [["react-next-pack", false], ["typescript-pack", false], ["zod-pack", false]]);
  const ts = out.recommendedPacks.find((p) => p.name === "typescript-pack");
  assert.deepEqual(ts.matched, { dependencies: ["typescript"], files: ["tsconfig.json"] });
  assert.ok(ts.description.length > 0);
  assert.deepEqual(ids(out.gaps), ids(out.detected));
});

test("AC-18: installed packs come first, then known packs, each alphabetical; EC-3: every match is listed", () => {
  const facts = withDeps({ fastify: "5.2.0" });
  const out = buildGapReport({ facts, catalogue: CATALOGUE, packs: [realPack("zod-pack"), fixturePack("legacy-conventions")], knownPacks: KNOWN_PACKS });
  assert.deepEqual(out.recommendedPacks.map((p) => [p.name, p.installed]), [
    ["zod-pack", true], ["node-backend-pack", false], ["react-next-pack", false], ["typescript-pack", false],
  ]);
});

test("EC-2/EC-1: only declared dependencies count, over every manifest; an unparsed manifest adds nothing", () => {
  const facts = structuredClone(FACTS);
  facts.manifests.push({ path: "apps/api/package.json", kind: "npm", parsed: true, dependencies: [{ name: "fastify", range: "^5", resolved: "5.2.0", group: "dependencies" }] });
  facts.manifests.push({ path: "apps/broken/package.json", kind: "npm", parsed: false, dependencies: null });
  const out = report({ facts });
  assert.ok(ids(out.gaps).includes("fastify"));
  const noFiles = report({ facts: { factsVersion: 1, manifests: [], configFiles: [] } });
  assert.deepEqual(noFiles.detected, []);
  assert.equal(noFiles.unclassifiedCount, 0);
});

test("PD-7: a pack name passed twice: the first registry is the active one, as in the resolver", () => {
  const impostor = { ...fixturePack("legacy-conventions"), name: "zod-pack" }; // no covers, no targets
  const out = report({ packs: [...frontendPacks(), impostor], facts: withDeps({ zod: "3.23.8" }) });
  assert.ok(out.diagnostics.some((d) => d.code === "pack-duplicate" && d.from === "resolver"));
  assert.deepEqual(out.covered.find((c) => c.id === "zod").by, [{ kind: "pack", name: "zod-pack" }]);
  assert.deepEqual(out.packsWithoutCovers, []);
  assert.deepEqual(out.targetMismatches.map((m) => m.owner.name), ["zod-pack"], "the first registry's targets");
  assert.equal(out.recommendedPacks.filter((p) => p.name === "zod-pack").length, 1);
});

test("workspace-internal dependencies are not counted as unclassified; a local link of a catalogue package is still evidence", () => {
  const facts = structuredClone(FACTS);
  facts.manifests.push({ path: "apps/web/package.json", kind: "npm", parsed: true, dependencies: [
    { name: "@acme/shared", range: "workspace:*", resolved: null, group: "dependencies" },
    { name: "@acme/tokens", range: "link:../../packages/tokens", resolved: null, group: "dependencies" },
    { name: "@acme/legacy", range: "file:../legacy", resolved: null, group: "dependencies" },
    { name: "@acme/portal", range: "portal:../portal", resolved: null, group: "dependencies" },
    { name: "clsx", range: "workspace:^", resolved: null, group: "dependencies" }, // also declared from the registry at the root
    { name: "@tanstack/react-query", range: "link:../vendor/react-query", resolved: null, group: "dependencies" },
  ] });
  const out = report({ facts });
  assert.equal(out.unclassifiedCount, 5, "the four internal packages are not counted; clsx still is");
  assert.deepEqual(out.gaps.find((g) => g.id === "tanstack-query")?.evidence.dependencies, ["@tanstack/react-query"]);
});

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

test("CLI: a symlinked or junctioned .claude/skills/<name> with a provenance record is read", () => {
  const root = mkdtempSync(join(tmpdir(), "gap-report-"));
  const outside = mkdtempSync(join(tmpdir(), "gap-report-skill-"));
  try {
    mkdirSync(join(root, ".git"));
    mkdirSync(join(root, ".claude", "skills"), { recursive: true });
    writeFileSync(join(outside, "provenance.json"), JSON.stringify({ kind: "adopted", status: "approved", targets: { msw: [2] } }));
    symlinkSync(outside, join(root, ".claude", "skills", "msw-handlers"), "junction");
    writeFileSync(join(root, ".claude", "engineering.json"), JSON.stringify({ version: 1, review: { extraSkills: ["msw-handlers"] } }));
    const args = [SCRIPT, "--project", root, "--facts", join(FIXTURES, "next-gitlab.facts.json")];
    for (const pack of FRONTEND) args.push("--pack", `${pack}=${registryPath(pack)}`);
    const out = JSON.parse(execFileSync(process.execPath, args, { encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: "" } }));
    assert.deepEqual(out.routedWithoutProvenance, []);
    assert.deepEqual(out.covered.find((c) => c.id === "msw")?.by, [{ kind: "skill", name: "msw-handlers" }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("CLI: --facts, --pack and the project's config, provenance and accepted gaps", () => {
  const root = mkdtempSync(join(tmpdir(), "gap-report-"));
  try {
    mkdirSync(join(root, ".git"));
    mkdirSync(join(root, ".claude", "skills", "storybook-stories"), { recursive: true });
    mkdirSync(join(root, ".claude", "engineering"), { recursive: true });
    writeFileSync(join(root, ".claude", "engineering.json"), JSON.stringify({ version: 1, review: { extraSkills: ["storybook-stories", "e2e-review"] } }));
    writeFileSync(join(root, ".claude", "skills", "storybook-stories", "provenance.json"), JSON.stringify({ kind: "adopted", status: "approved", targets: { storybook: [8] } }));
    writeFileSync(join(root, ".claude", "engineering", "accepted-gaps.json"), JSON.stringify({ accepted: [{ id: "msw", reason: "test-only", acceptedAt: "2026-12-09" }] }));
    const args = [SCRIPT, "--project", root, "--facts", join(FIXTURES, "next-gitlab.facts.json")];
    for (const pack of FRONTEND) args.push("--pack", `${pack}=${registryPath(pack)}`);
    const out = JSON.parse(execFileSync(process.execPath, args, { encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: "" } }));
    assert.deepEqual(Object.keys(out), ["detected", "covered", "gaps", "accepted", "removableAccepted", "unclassifiedCount", "routedWithoutProvenance",
      "targetMismatches", "packsWithoutCovers", "recommendedPacks", "activePacks", "diagnostics"]);
    assert.deepEqual(ids(out.gaps), ["graphql-codegen", "playwright", "react-hook-form"]);
    assert.deepEqual(ids(out.accepted), ["msw"]);
    assert.deepEqual(out.routedWithoutProvenance, ["e2e-review"]);
    assert.equal(out.unclassifiedCount, 5);
    assert.deepEqual(out.diagnostics.filter((d) => d.level === "error"), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("CLI: a usage error and an unreadable facts file are diagnostics; the exit code is 0", () => {
  const root = mkdtempSync(join(tmpdir(), "gap-report-"));
  try {
    mkdirSync(join(root, ".git"));
    const out = JSON.parse(execFileSync(process.execPath, [SCRIPT, "--project", root, "--facts", join(root, "nope.json"), "--pack", "broken"], { encoding: "utf8" }));
    const codes = out.diagnostics.map((d) => d.code);
    assert.ok(codes.includes("usage"));
    assert.ok(codes.includes("facts-unreadable"));
    assert.deepEqual(out.gaps, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
