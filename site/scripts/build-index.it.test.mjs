// Integration test: spawns `node scripts/build-index.mjs` for real (no mocking
// of fs/child_process) and asserts on the actual site/src/catalog.json it
// writes. Slower than a unit test on purpose — this is the only place we
// prove the wiring in build-index.mjs (readSidecar + attachKeywords + the
// AC-20 "never exit non-zero" guarantee) actually works end to end.
//
// AC-20's "never exit non-zero" guarantee is SCOPED TO KEYWORD STALENESS
// ONLY (a stale/drifted contentHash in the keywords sidecar — see the test
// below this one): that's a warn-and-continue case by design. Version drift
// between plugin.json and marketplace.json (AC-35, further below) is a
// DIFFERENT cause and deliberately DOES exit non-zero — do not read this
// comment as forbidding that, and do not "fix" AC-35 back into a warning
// because of it.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE_ROOT = resolve(HERE, ".."); // site/
const REPO_ROOT = resolve(SITE_ROOT, ".."); // repo root
const BUILD_SCRIPT = resolve(SITE_ROOT, "scripts", "build-index.mjs");
const CATALOG_PATH = resolve(SITE_ROOT, "src", "catalog.json");
const KEYWORDS_PATH = resolve(SITE_ROOT, "data", "keywords.json");
const KEYWORDS_BACKUP_PATH = resolve(SITE_ROOT, "data", "keywords.json.it-backup");
const MARKETPLACE_PATH = resolve(REPO_ROOT, ".claude-plugin", "marketplace.json");
const MARKETPLACE_BACKUP_PATH = resolve(REPO_ROOT, ".claude-plugin", "marketplace.json.it-backup");

function runBuildIndex() {
  return spawnSync(process.execPath, [BUILD_SCRIPT], {
    cwd: SITE_ROOT,
    encoding: "utf8",
  });
}

describe("build-index.mjs (integration)", () => {
  it("exits 0, writes catalog.json, and attaches keywords to all 38 artifacts", () => {
    const result = runBuildIndex();
    expect(result.status).toBe(0);

    const catalog = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));
    expect(catalog.artifacts.length).toBe(38);
    for (const artifact of catalog.artifacts) {
      expect(Array.isArray(artifact.keywords)).toBe(true);
      expect(artifact.keywords.length).toBeGreaterThan(0);
    }
  });

  it("produces tags byte-identical to the pre-change AC-13 baseline", () => {
    const result = runBuildIndex();
    expect(result.status).toBe(0);

    const catalog = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));
    const stats = { plugins: 0, skills: 0, agents: 0, commands: 0 };
    const plural = { plugin: "plugins", skill: "skills", agent: "agents", command: "commands" };
    for (const a of catalog.artifacts) stats[plural[a.type]]++;
    expect(stats).toEqual({ plugins: 9, skills: 22, agents: 6, commands: 1 });

    const allTags = [...new Set(catalog.artifacts.flatMap((a) => a.tags))].sort();
    expect(allTags).toEqual([
      "architecture",
      "backend",
      "bundle",
      "check",
      "citations",
      "contracts",
      "convention-packs",
      "conventions",
      "creator",
      "deprecated",
      "design",
      "drizzle",
      "engineering",
      "engineering-core",
      "examples",
      "expert",
      "fastify",
      "frontend",
      "implementation",
      "implementer",
      "insights",
      "investigation",
      "language",
      "library",
      "next",
      "nextjs",
      "node",
      "onion",
      "orm",
      "plan",
      "planner",
      "planning",
      "postgresql",
      "pr",
      "principles",
      "react",
      "read-only",
      "requirements",
      "research",
      "researcher",
      "retro",
      "review",
      "reviewer",
      "run",
      "schemas",
      "sdd",
      "security",
      "self",
      "setup",
      "spec",
      "spec-driven-development",
      "structure",
      "table",
      "testing",
      "types",
      "typescript",
      "ui",
      "validation",
      "verification",
      "verifier",
      "version",
      "write",
      "zod",
    ]);
  });

  it("leaves registry skills out of the catalog (SPEC-05 D-6, AC-23)", () => {
    expect(runBuildIndex().status).toBe(0);
    const catalog = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));
    const ids = catalog.artifacts.map((a) => a.id);
    expect(ids.filter((id) => id.endsWith("/skill/conventions"))).toEqual([]);
    expect(ids).not.toContain("engineering-core/skill/roles");
    // The work skills of core and the packs are still listed.
    expect(ids).toContain("engineering-core/skill/pr-self-review");
    expect(ids).toContain("zod-pack/skill/zod");
  });

  it("shows on each pack's page the roles its registry provides (AC-23)", () => {
    expect(runBuildIndex().status).toBe(0);
    const catalog = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));
    const rolesOf = (plugin) => catalog.artifacts.find((a) => a.id === plugin + "/plugin/" + plugin).roles;
    expect(rolesOf("typescript-pack")).toEqual([{ role: "language", skills: ["typescript-expert"] }]);
    expect(rolesOf("zod-pack")).toEqual([{ role: "validation", skills: ["zod"] }]);
    expect(rolesOf("react-next-pack").map((r) => r.role)).toEqual(["frontend-architecture", "frontend-framework", "ui-testing", "security-examples"]);
    expect(rolesOf("node-backend-pack").map((r) => r.role)).toEqual(["backend-architecture", "backend-framework", "data-access", "schema-design", "security-examples"]);
    for (const plugin of ["typescript-pack", "zod-pack", "react-next-pack", "node-backend-pack"]) {
      const page = catalog.artifacts.find((a) => a.id === plugin + "/plugin/" + plugin);
      expect(page.body).toContain("## Roles provided");
      for (const r of page.roles) expect(page.body).toContain("| `" + r.role + "` |");
      // The registry on disk is the source.
      const registry = JSON.parse(readFileSync(resolve(REPO_ROOT, "plugins", plugin, "skills", "conventions", "conventions.json"), "utf8"));
      expect(page.roles.map((r) => r.role)).toEqual(Object.keys(registry.roles));
    }
    // A plugin without a registry has no roles.
    expect(rolesOf("engineering-core")).toBeUndefined();
    expect(rolesOf("engineering-paved-path")).toBeUndefined();
  });

  it("has a sidecar entry for every artifact, and none for an artifact that does not exist (AC-23)", () => {
    expect(runBuildIndex().status).toBe(0);
    const catalog = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));
    const sidecar = JSON.parse(readFileSync(KEYWORDS_PATH, "utf8"));
    const ids = catalog.artifacts.map((a) => a.id).sort();
    expect(Object.keys(sidecar.artifacts).sort()).toEqual(ids);
  });

  it("is deterministic across two consecutive runs, excluding generatedAt/updatedAt timestamps", () => {
    const first = runBuildIndex();
    expect(first.status).toBe(0);
    const catalog1 = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));

    const second = runBuildIndex();
    expect(second.status).toBe(0);
    const catalog2 = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));

    // `catalog.generatedAt` is `new Date().toISOString()` at build time — it
    // legitimately differs between runs, as can `updatedAt` (a git commit
    // date) if git state moves under us. Strip both before comparing.
    const strip = (catalog) => ({
      ...catalog,
      generatedAt: null,
      artifacts: catalog.artifacts.map((a) => ({ ...a, updatedAt: null })),
    });

    expect(strip(catalog1)).toEqual(strip(catalog2));
  });

  it("still exits 0 and NAMES the artifact when a sidecar entry has a deliberately drifted hash", () => {
    mkdirSync(dirname(KEYWORDS_BACKUP_PATH), { recursive: true });
    copyFileSync(KEYWORDS_PATH, KEYWORDS_BACKUP_PATH);
    try {
      const sidecar = JSON.parse(readFileSync(KEYWORDS_PATH, "utf8"));
      const [firstId] = Object.keys(sidecar.artifacts);
      sidecar.artifacts[firstId].contentHash = "sha256:deliberately-drifted-for-test";
      writeFileSync(KEYWORDS_PATH, JSON.stringify(sidecar, null, 2) + "\n");

      const result = runBuildIndex();
      expect(result.status).toBe(0);
      expect(result.stderr).toContain(firstId);
    } finally {
      copyFileSync(KEYWORDS_BACKUP_PATH, KEYWORDS_PATH);
      rmSync(KEYWORDS_BACKUP_PATH, { force: true });
      // Restore catalog.json to the clean (non-drifted) state for subsequent tests/dev.
      runBuildIndex();
    }
  });

  it("fails (non-zero exit) and names BOTH values when plugin.json and marketplace.json versions disagree (AC-35)", () => {
    // Version drift is a distinct cause from AC-20's keyword-sidecar staleness
    // above — AC-20 only warns, but AC-35 must fail hard, so this must NOT
    // exit 0 the way the sidecar-drift test above does.
    mkdirSync(dirname(MARKETPLACE_BACKUP_PATH), { recursive: true });
    copyFileSync(MARKETPLACE_PATH, MARKETPLACE_BACKUP_PATH);
    try {
      const pluginManifestPath = resolve(
        REPO_ROOT,
        "plugins",
        "engineering-paved-path",
        ".claude-plugin",
        "plugin.json",
      );
      const manifestVersion = JSON.parse(readFileSync(pluginManifestPath, "utf8")).version;
      const driftedVersion = "9.9.9-it-drift-test";

      const marketplace = JSON.parse(readFileSync(MARKETPLACE_PATH, "utf8"));
      const entry = marketplace.plugins.find((p) => p.name === "engineering-paved-path");
      entry.version = driftedVersion;
      writeFileSync(MARKETPLACE_PATH, JSON.stringify(marketplace, null, 2) + "\n");

      const result = runBuildIndex();
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("engineering-paved-path");
      expect(result.stderr).toContain(manifestVersion);
      expect(result.stderr).toContain(driftedVersion);
    } finally {
      copyFileSync(MARKETPLACE_BACKUP_PATH, MARKETPLACE_PATH);
      rmSync(MARKETPLACE_BACKUP_PATH, { force: true });
      // The drifted run exits before writing catalog.json, so no rebuild is
      // needed to clean it up — but rebuild anyway so a run that DID make it
      // past the drift check (e.g. after a future fix) doesn't leave a stale
      // catalog behind for subsequent tests/dev.
      runBuildIndex();
    }
  });
});
