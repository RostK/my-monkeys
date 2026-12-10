// Tests for the facts collector (SPEC-06 AC-1…AC-5, EC-1, EC-2, EC-4, EC-9). Run with
// `npm run test:repo-facts` (node --test plugins/engineering-core/scripts/repo-facts.test.mjs).
//
// Fixtures live in scripts/fixtures/repo-facts/<name>/ at the repository root. A fixture cannot
// hold a real .git directory, so each CLI test copies it to a temp directory, runs `git init`
// and `git remote add` there, hashes the tree, runs the script, and checks the hash again.
// Every document the CLI prints is validated against schemas/repo-facts.schema.json with ajv.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv";
import {
  BUILTIN_CONFIG_PATTERNS, FACTS_VERSION, MANIFEST_KINDS, WALK_MAX_DEPTH, cleanVersion, collectFacts,
  hostKindOf, isCodegenScript, loadCatalogPatterns, parseArgs, parseJsonc, parseYamlMappings, yarnHeaderDescriptors,
} from "./repo-facts.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..", "..");
const SCRIPT = join(HERE, "repo-facts.mjs");
const FIXTURES = join(REPO, "scripts", "fixtures", "repo-facts");
const SCHEMA = JSON.parse(readFileSync(join(REPO, "schemas", "repo-facts.schema.json"), "utf8"));
const validate = new Ajv({ allErrors: true, strict: false }).compile(SCHEMA);

const NO_GIT = Object.freeze({ remoteUrl: () => null, originHead: () => null });

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

const tempDirs = [];
process.on("exit", () => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

function git(cwd, ...args) {
  execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
}

/**
 * Instruction files are stored in the fixtures under neutral names, so a session working in
 * this repository never loads them: CLAUDE.fixture.md, AGENTS.fixture.md and dot-claude/.
 * The temp copy gets the real names back.
 */
const FIXTURE_NAMES = new Map([["CLAUDE.fixture.md", "CLAUDE.md"], ["AGENTS.fixture.md", "AGENTS.md"], ["dot-claude", ".claude"]]);
function restoreInstructionNames(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const real = FIXTURE_NAMES.get(e.name);
    const path = join(dir, real ?? e.name);
    if (real) renameSync(join(dir, e.name), path);
    if (e.isDirectory()) restoreInstructionNames(path);
  }
}

/** A temp copy of a fixture (or any directory), made a git repository, with an optional remote. */
function repoFrom(source, { remote = null, originHead = null } = {}) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "repo-facts-")));
  tempDirs.push(dir);
  const root = join(dir, "repo");
  cpSync(source, root, { recursive: true });
  restoreInstructionNames(root);
  git(root, "init", "-q");
  if (remote) git(root, "remote", "add", "origin", remote);
  if (originHead) git(root, "symbolic-ref", "refs/remotes/origin/HEAD", `refs/remotes/origin/${originHead}`);
  return root;
}

/** sha256 over every file under `dir` (path and bytes), .git included. */
function treeHash(dir) {
  const hash = createHash("sha256");
  const visit = (rel) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) visit(path);
      else hash.update(`${path}\0`).update(readFileSync(join(dir, path))).update("\0");
    }
  };
  visit("");
  return hash.digest("hex");
}

function runCli(args, { cwd = REPO, env = {} } = {}) {
  const out = execFileSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: "", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return { text: out, facts: JSON.parse(out) };
}

function assertValid(facts, label) {
  const ok = validate(facts);
  assert.ok(ok, `${label}: ${JSON.stringify(validate.errors, null, 2)}`);
}

/** Runs the CLI on a fixture copy; checks the schema and that nothing was written. */
function factsOf(name, gitOptions = {}, extraArgs = []) {
  const root = repoFrom(join(FIXTURES, name), gitOptions);
  const before = treeHash(root);
  const { text, facts } = runCli(["--project", root, ...extraArgs]);
  assert.equal(treeHash(root), before, `${name}: the tree changed during the run (AC-1)`);
  assertValid(facts, name);
  return { root, text, facts };
}

/** An in-memory reader: `files` maps a "/"-path to its text; a path ending in "/" is an empty dir. */
function memoryReader(files, { shuffle = false } = {}) {
  const dirs = new Map([["", new Map()]]);
  const texts = new Map();
  for (const [path, text] of Object.entries(files)) {
    const isDir = path.endsWith("/");
    const segs = path.replace(/\/$/, "").split("/");
    for (let i = 0; i < segs.length; i += 1) {
      const parent = segs.slice(0, i).join("/");
      const self = segs.slice(0, i + 1).join("/");
      const dir = i < segs.length - 1 || isDir;
      if (!dirs.has(parent)) dirs.set(parent, new Map());
      dirs.get(parent).set(segs[i], dir);
      if (dir && !dirs.has(self)) dirs.set(self, new Map());
    }
    if (!isDir) texts.set(path, text);
  }
  return {
    list(rel) {
      const d = dirs.get(rel);
      if (!d) return null;
      const out = [...d].map(([name, dir]) => ({ name, dir, link: false }));
      return shuffle ? out.reverse() : out.sort((a, b) => (a.name < b.name ? -1 : 1));
    },
    read: (rel) => (texts.has(rel) ? texts.get(rel) : null),
  };
}

const depsOf = (facts, path) => Object.fromEntries(facts.manifests.find((m) => m.path === path).dependencies.map((d) => [d.name, d]));

// ---------------------------------------------------------------------------
// The script's own guarantees (AC-1, AC-5): what it imports and which processes it starts
// ---------------------------------------------------------------------------

test("AC-1: Node built-ins only; no write, network or spawn API beyond the two git reads", () => {
  const source = readFileSync(SCRIPT, "utf8");
  const imports = [...source.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(imports, ["./resolve-conventions.mjs", "node:child_process", "node:fs", "node:path", "node:url"]);
  assert.match(source, /import \{ execFileSync \} from "node:child_process";/);
  assert.match(source, /import \{ readdirSync, readFileSync, realpathSync, statSync \} from "node:fs";/);
  for (const banned of [/\bwriteFile/, /\bappendFile/, /\bmkdir/, /\brmSync\b/, /\bunlink/, /\brename/, /\bcopyFile/, /\bcpSync\b/,
    /\bfetch\(/, /node:https?/, /node:net/, /\bspawn/, /\bexecSync\b/, /(?<![.\w])exec\(/, /\bfork\(/]) {
    assert.doesNotMatch(source, banned, String(banned));
  }
  assert.equal(source.match(/execFileSync\(/g).length, 1, "one process helper");
  const gitCalls = [...source.matchAll(/run\((\[[^\]]*\])\)/g)].map((m) => m[1]);
  assert.deepEqual(gitCalls, ['["config", "--get", "remote.origin.url"]', '["symbolic-ref", "refs/remotes/origin/HEAD"]']);
});

test("AC-5 / EC-4: host kind from the host name only", () => {
  const cases = [
    ["https://github.com/octo-org/billing-portal.git", "github"],
    ["git@github.com:octo-org/billing-portal.git", "github"],
    ["ssh://git@github.enterprise.example:22/octo/x.git", "github"],
    ["git@gitlab.com:group/sub/project.git", "gitlab"],
    ["https://gitlab.acme-internal.example/platform/web.git", "gitlab"],
    ["git@code.example.org:infra/deployer.git", "other"],
    ["ssh://git@code.example.org:2222/infra/deployer.git", "other"],
    ["https://git.example.org/github-mirror/gitlab-tools.git", "other"], // the path does not count
    ["https://user:token@bitbucket.org/team/repo.git", "other"],
    ["file:///srv/git/repo.git", "other"],
    ["/srv/git/repo.git", "other"],
    ["../upstream", "other"],
    ["C:\\git\\repo.git", "other"],
    ["", "none"],
    [null, "none"],
  ];
  for (const [url, kind] of cases) assert.equal(hostKindOf(url), kind, String(url));
});

test("only host kind and default branch come out of the git reader", () => {
  const facts = collectFacts("/p", {
    reader: memoryReader({ "package.json": "{}" }),
    git: { remoteUrl: () => "git@gitlab.secret-host.example:owner-x/repo-y.git", originHead: () => "refs/remotes/origin/trunk" },
    catalogPatterns: [],
  });
  assert.deepEqual(facts.git, { hostKind: "gitlab", defaultBranch: "trunk" });
  const text = JSON.stringify(facts);
  for (const part of ["secret-host", "owner-x", "repo-y", "git@"]) assert.ok(!text.includes(part), part);
});

// ---------------------------------------------------------------------------
// Fixtures through the CLI (AC-1…AC-5)
// ---------------------------------------------------------------------------

const PNPM_REMOTE = "git@gitlab.acme-internal.example:platform-team/storefront-web.git";

test("js-pnpm-gitlab: monorepo manifests, pnpm resolution, config files, scripts, docs, git (AC-2, EC-1, EC-2)", () => {
  const { facts, text } = factsOf("js-pnpm-gitlab", { remote: PNPM_REMOTE, originHead: "develop" });
  assert.equal(facts.factsVersion, FACTS_VERSION);
  assert.deepEqual(facts.manifests.map((m) => [m.path, m.kind, m.parsed]), [
    ["apps/web/package.json", "npm", true],
    ["package.json", "npm", true],
    ["packages/shared-ui/package.json", "npm", true],
  ]);
  assert.deepEqual(facts.lockfile, { kind: "pnpm", path: "pnpm-lock.yaml" });

  const web = depsOf(facts, "apps/web/package.json");
  assert.deepEqual(web.next, { name: "next", range: "14.2.3", resolved: "14.2.3", group: "dependencies" });
  assert.equal(web.react.resolved, "18.3.1");
  assert.equal(web["@tanstack/react-query"].resolved, "5.40.0");
  assert.equal(web["@storybook/react"].resolved, "8.1.5");
  assert.equal(web["@playwright/test"].group, "devDependencies");
  assert.equal(web["shared-ui"].resolved, null, "a workspace link has no version");
  const root = depsOf(facts, "package.json");
  assert.equal(root.vitest.resolved, "1.6.0");
  assert.equal(root.typescript.resolved, "5.4.5");
  assert.deepEqual(depsOf(facts, "packages/shared-ui/package.json").react, { name: "react", range: ">=18", resolved: null, group: "peerDependencies" });
  // EC-2: transitive packages of the lockfile are not dependencies.
  for (const transitive of ["scheduler", "loose-envify", "js-tokens"]) assert.ok(!text.includes(`"${transitive}"`), transitive);

  assert.deepEqual(facts.configFiles, [
    { path: "apps/web/.storybook/", pattern: ".storybook/" },
    { path: "apps/web/next.config.mjs", pattern: "next.config.*" },
    { path: "apps/web/playwright.config.ts", pattern: "playwright.config.*" },
    { path: "apps/web/tsconfig.json", pattern: "tsconfig*.json" },
    { path: "codegen.ts", pattern: "codegen.{ts,yml,yaml}" },
    { path: "pnpm-workspace.yaml", pattern: "pnpm-workspace.yaml" },
    { path: "tsconfig.base.json", pattern: "tsconfig*.json" },
    { path: "tsconfig.json", pattern: "tsconfig*.json" },
    { path: "vitest.config.ts", pattern: "vitest.config.*" },
  ]);
  assert.deepEqual(facts.scripts, [
    { manifest: "apps/web/package.json", name: "gen:api", command: "openapi-typescript ../../api/openapi.yaml -o src/generated/api.ts" },
    { manifest: "package.json", name: "codegen", command: "graphql-codegen --config codegen.ts" },
    { manifest: "package.json", name: "prepare", command: "husky" },
  ]);
  assert.deepEqual(facts.generatedDirs, ["apps/web/src/generated", "apps/web/src/gql"]);
  assert.deepEqual(facts.git, { hostKind: "gitlab", defaultBranch: "develop" });
  assert.deepEqual(facts.docs, { claudeMd: true, agentsMd: false, rulesDir: true, adrDir: "docs/adr", learnings: ["apps/web/LEARNINGS.md"] });
  assert.deepEqual(facts.sdd, {
    specDirs: ["specs"], planDirs: ["plans/done"],
    specFiles: ["specs/SPEC-01-fixture.md"], planFiles: ["plans/done/PLAN-01-fixture.md"],
  });

  // AC-5: nothing of the remote URL beyond the host kind.
  for (const part of [PNPM_REMOTE, "acme-internal", "platform-team", "storefront-web", "gitlab.acme", "git@"]) {
    assert.ok(!text.includes(part), `output contains ${part}`);
  }
});

const NPM_REMOTE = "https://github.com/octo-org/billing-portal.git";

test("js-npm-github: package-lock v3 resolution, declared only; github; no origin/HEAD", () => {
  const { facts, text } = factsOf("js-npm-github", { remote: NPM_REMOTE });
  assert.deepEqual(facts.lockfile, { kind: "npm", path: "package-lock.json" });
  const deps = depsOf(facts, "package.json");
  assert.deepEqual(Object.keys(deps), ["@prisma/client", "fsevents", "jest", "prisma", "react", "typescript", "zod"]);
  assert.deepEqual(deps.zod, { name: "zod", range: "^3.22.4", resolved: "3.23.8", group: "dependencies" });
  assert.equal(deps.react.resolved, "18.3.1");
  assert.equal(deps.typescript.resolved, "5.4.5");
  assert.deepEqual(deps.fsevents, { name: "fsevents", range: "^2.3.3", resolved: null, group: "optionalDependencies" });
  assert.ok(!text.includes("loose-envify") && !text.includes("js-tokens"), "EC-2");
  assert.deepEqual(facts.scripts, [{ manifest: "package.json", name: "db:generate", command: "prisma generate" }]);
  assert.deepEqual(facts.git, { hostKind: "github", defaultBranch: null });
  assert.deepEqual(facts.docs, { claudeMd: false, agentsMd: true, rulesDir: false, adrDir: "docs/decisions", learnings: ["LEARNINGS.md"] });
  assert.deepEqual(facts.sdd.specDirs, ["docs"]);
  assert.deepEqual(facts.sdd.planDirs, []);
  for (const part of [NPM_REMOTE, "octo-org", "billing-portal", "github.com"]) assert.ok(!text.includes(part), part);
});

test("go-only: an unparsed ecosystem is reported with dependencies null (AC-3); custom host is other (EC-4)", () => {
  const { facts, text } = factsOf("go-only", { remote: "ssh://git@code.example.org:2222/infra/deployer.git", originHead: "main" });
  assert.deepEqual(facts.manifests, [{ path: "go.mod", kind: "go", parsed: false, dependencies: null }]);
  assert.deepEqual(facts.lockfile, { kind: "unknown", path: "go.sum" });
  assert.deepEqual(facts.configFiles, []);
  assert.deepEqual(facts.scripts, []);
  assert.deepEqual(facts.git, { hostKind: "other", defaultBranch: "main" });
  for (const part of ["code.example.org", "infra", "deployer", "2222"]) assert.ok(!text.includes(part), part);
});

test("no-remote: host kind none, no lockfile, a malformed manifest is unparsed, not fatal", () => {
  const { facts } = factsOf("no-remote");
  assert.deepEqual(facts.git, { hostKind: "none", defaultBranch: null });
  assert.deepEqual(facts.lockfile, { kind: null, path: null });
  assert.deepEqual(facts.manifests, [
    { path: "ml/requirements.txt", kind: "python", parsed: false, dependencies: null },
    { path: "package.json", kind: "npm", parsed: true, dependencies: [] },
    { path: "tools/broken/package.json", kind: "npm", parsed: false, dependencies: null },
  ]);
  assert.deepEqual(facts.docs, { claudeMd: false, agentsMd: false, rulesDir: false, adrDir: null, learnings: [] });
});

test("yarn berry, yarn classic and bun.lock resolve declared dependencies", () => {
  const berryFacts = factsOf("js-yarn-berry").facts;
  assert.deepEqual(berryFacts.configFiles, [{ path: ".yarnrc.yml", pattern: ".yarnrc.yml" }], "berry is told by .yarnrc.yml");
  const berry = depsOf(berryFacts, "package.json");
  assert.deepEqual([berry.react.resolved, berry.zod.resolved, berry.vitest.resolved], ["18.3.1", "4.1.5", "2.0.5"],
    "zod ^4.0.0 picks its own entry, not the zod 3 one");
  const classic = factsOf("js-yarn-classic");
  assert.equal(classic.facts.lockfile.kind, "yarn");
  assert.ok(!classic.facts.configFiles.some((c) => c.path === ".yarnrc.yml"), "classic has no .yarnrc.yml");
  const c = depsOf(classic.facts, "package.json");
  assert.deepEqual([c["@babel/core"].resolved, c.express.resolved], ["7.24.5", "4.19.2"]);
  assert.ok(!classic.text.includes('"debug"'), "EC-2");
  const bun = factsOf("js-bun");
  assert.deepEqual(bun.facts.lockfile, { kind: "bun", path: "bun.lock" });
  const b = depsOf(bun.facts, "package.json");
  assert.deepEqual([b.hono.resolved, b["drizzle-orm"].resolved, b["drizzle-kit"].resolved, b["@types/bun"].resolved], ["4.5.1", "0.33.0", "0.24.2", "1.1.6"]);
  assert.ok(!bun.text.includes('"bun-types"'), "EC-2");
  assert.deepEqual(bun.facts.configFiles, [{ path: "drizzle.config.ts", pattern: "drizzle.config.*" }]);
});

test("--match adds config patterns; output is byte-identical across runs", () => {
  const root = repoFrom(join(FIXTURES, "js-npm-github"));
  const first = runCli(["--project", root, "--match", "prisma/schema.prisma", "--match", "*.md"]);
  assertValid(first.facts, "--match");
  assert.deepEqual(first.facts.configFiles.filter((c) => c.pattern !== "jest.config.*"), [
    { path: "AGENTS.md", pattern: "*.md" },
    { path: "LEARNINGS.md", pattern: "*.md" },
    { path: "prisma/schema.prisma", pattern: "prisma/schema.prisma" },
  ]);
  const second = runCli(["--project", root, "--match", "prisma/schema.prisma", "--match", "*.md"]);
  assert.equal(second.text, first.text);
});

test("AC-1: the project root is the SPEC-04 reader's; --project, then CLAUDE_PROJECT_DIR", () => {
  const root = repoFrom(join(FIXTURES, "js-pnpm-gitlab"));
  mkdirSync(join(root, ".claude"), { recursive: true });
  writeFileSync(join(root, ".claude", "engineering.json"), '{ "version": 1 }\n');
  // From a subdirectory, the repository root (nearest .git, where the config file is) is used.
  const fromSub = runCli(["--project", join(root, "apps", "web")]).facts;
  assert.ok(fromSub.manifests.some((m) => m.path === "package.json"));
  assert.ok(fromSub.manifests.some((m) => m.path === "apps/web/package.json"));
  const fromEnv = runCli([], { cwd: tmpdir(), env: { CLAUDE_PROJECT_DIR: root } }).facts;
  assert.deepEqual(fromEnv, fromSub);
});

test("D-22: with no config file yet, a subdirectory still resolves to the repository root", () => {
  const root = repoFrom(join(FIXTURES, "js-pnpm-gitlab"));
  assert.equal(existsSync(join(root, ".claude", "engineering.json")), false);
  const fromRoot = runCli(["--project", root]).facts;
  const fromSub = runCli(["--project", join(root, "apps", "web")]).facts;
  assert.ok(fromSub.manifests.some((m) => m.path === "package.json"), "the root manifest is seen from a subdirectory");
  assert.ok(fromSub.manifests.some((m) => m.path === "apps/web/package.json"));
  assert.deepEqual(fromSub, fromRoot);
});

test("greeting-app (the sdd-engineering eval fixture) validates", () => {
  const { facts } = factsOf(join("..", "..", "..", "plugins", "sdd-engineering", "evals", "fixtures", "greeting-app"));
  assert.deepEqual(facts.manifests, [{ path: "package.json", kind: "npm", parsed: true, dependencies: [] }]);
  assert.deepEqual(facts.lockfile, { kind: null, path: null });
  assert.equal(facts.git.hostKind, "none");
});

// ---------------------------------------------------------------------------
// Pure functions over an in-memory reader
// ---------------------------------------------------------------------------

test("EC-9: the walk is bounded in depth and skips dependency, build and dot directories", () => {
  const deep = `${"a/".repeat(WALK_MAX_DEPTH)}package.json`; // in a directory WALK_MAX_DEPTH deep
  const tooDeep = `${"a/".repeat(WALK_MAX_DEPTH + 1)}package.json`;
  const facts = collectFacts("/p", {
    reader: memoryReader({
      "package.json": '{"dependencies":{"x":"1"}}',
      [deep]: "{}",
      [tooDeep]: "{}",
      "node_modules/x/package.json": "{}",
      "dist/package.json": "{}",
      ".hidden/package.json": "{}",
      "src/deep/LEARNINGS.md": "",
      "src/deep/SPEC-9-x.md": "",
      "src/deep/component.tsx": "never read",
    }),
    git: NO_GIT,
    catalogPatterns: [],
  });
  assert.deepEqual(facts.manifests.map((m) => m.path), [deep, "package.json"]);
  assert.deepEqual(facts.docs.learnings, ["src/deep/LEARNINGS.md"]);
  assert.deepEqual(facts.sdd.specDirs, ["src/deep"]);
  assertValid(facts, "walk");
});

test("EC-9: config files are matched only in the root and manifest directories", () => {
  const facts = collectFacts("/p", {
    reader: memoryReader({
      "package.json": "{}",
      "packages/a/package.json": "{}",
      "packages/a/jest.config.js": "",
      "packages/b/jest.config.js": "", // no manifest here
      "src/vitest.config.ts": "",
      "playwright.config.ts": "",
      ".github/workflows/ci.yml": "",
      "prisma/schema.prisma": "",
    }),
    git: NO_GIT,
    catalogPatterns: ["schema.prisma", "prisma/schema.prisma", "playwright.config.*"],
  });
  assert.deepEqual(facts.configFiles, [
    { path: ".github/workflows/", pattern: ".github/workflows/" },
    { path: "packages/a/jest.config.js", pattern: "jest.config.*" },
    { path: "playwright.config.ts", pattern: "playwright.config.*" },
    { path: "prisma/schema.prisma", pattern: "prisma/schema.prisma" },
  ]);
});

test("output does not depend on listing order", () => {
  const files = {
    "package.json": '{"devDependencies":{"b":"1","a":"2"},"dependencies":{"a":"2"},"scripts":{"prepare":"x","codegen":"y"}}',
    "z/package.json": "{}",
    "b/package.json": "{}",
    "tsconfig.json": "",
    "tsconfig.base.json": "",
  };
  const run = (shuffle) => JSON.stringify(collectFacts("/p", { reader: memoryReader(files, { shuffle }), git: NO_GIT, catalogPatterns: [] }));
  assert.equal(run(true), run(false));
  const facts = JSON.parse(run(false));
  assert.deepEqual(facts.manifests[1].dependencies.map((d) => `${d.name}:${d.group}`), ["a:dependencies", "a:devDependencies", "b:devDependencies"]);
});

test("a malformed lockfile resolves nothing and keeps its kind", () => {
  const facts = collectFacts("/p", {
    reader: memoryReader({ "package.json": '{"dependencies":{"x":"^1"}}', "package-lock.json": "{ not json" }),
    git: NO_GIT,
    catalogPatterns: [],
  });
  assert.deepEqual(facts.lockfile, { kind: "npm", path: "package-lock.json" });
  assert.equal(facts.manifests[0].dependencies[0].resolved, null);
});

test("npm workspaces: a workspace's own pin wins over the hoisted one", () => {
  const lock = JSON.stringify({
    lockfileVersion: 3,
    packages: {
      "": {}, "apps/a": {},
      "node_modules/zod": { version: "4.0.1" },
      "apps/a/node_modules/zod": { version: "3.23.8" },
      "node_modules/a": { resolved: "apps/a", link: true },
    },
  });
  const facts = collectFacts("/p", {
    reader: memoryReader({
      "package.json": '{"dependencies":{"zod":"^4","a":"*"}}',
      "apps/a/package.json": '{"dependencies":{"zod":"^3"}}',
      "package-lock.json": lock,
    }),
    git: NO_GIT,
    catalogPatterns: [],
  });
  assert.equal(depsOf(facts, "apps/a/package.json").zod.resolved, "3.23.8");
  assert.equal(depsOf(facts, "package.json").zod.resolved, "4.0.1");
  assert.equal(depsOf(facts, "package.json").a.resolved, null);
});

test("pnpm 5 single-project lockfile (no importers) resolves", () => {
  const facts = collectFacts("/p", {
    reader: memoryReader({
      "package.json": '{"dependencies":{"react":"^17"}}',
      "pnpm-lock.yaml": "lockfileVersion: 5.4\n\nspecifiers:\n  react: ^17\n\ndependencies:\n  react: 17.0.2\n\npackages:\n\n  /react/17.0.2:\n    dev: false\n",
    }),
    git: NO_GIT,
    catalogPatterns: [],
  });
  assert.equal(facts.manifests[0].dependencies[0].resolved, "17.0.2");
});

test("generated dirs: only gitignored paths a codegen script names, anchored and negated rules honoured", () => {
  const facts = collectFacts("/p", {
    reader: memoryReader({
      "package.json": JSON.stringify({
        scripts: {
          "gen:types": "tool --out ./src/__generated__/types.ts && tool -o=lib/kept/x.ts",
          build: "tsc --outDir dist",
          "db:generate": "prisma generate --schema prisma/schema.prisma",
        },
      }),
      ".gitignore": "dist\nsrc/__generated__/\nlib/*\n!lib/kept\nnode_modules\n",
    }),
    git: NO_GIT,
    catalogPatterns: [],
  });
  assert.deepEqual(facts.scripts.map((s) => s.name), ["db:generate", "gen:types"]);
  assert.deepEqual(facts.generatedDirs, ["src/__generated__"]);
});

test("catalogue: patterns come from data/known-technologies.json; a missing file is tolerated", () => {
  const patterns = loadCatalogPatterns();
  assert.ok(Array.isArray(patterns));
  assert.ok(patterns.every((p) => typeof p === "string"));
  assert.deepEqual(loadCatalogPatterns(join(REPO, "no-such-catalogue.json")), []);
  for (const required of ["playwright.config.*", ".storybook/", "codegen.{ts,yml,yaml}", "vitest.config.*", "jest.config.*", "next.config.*", "drizzle.config.*", "tsconfig*.json"]) {
    assert.ok(BUILTIN_CONFIG_PATTERNS.includes(required), required);
  }
});

test("small parsers and predicates", () => {
  assert.equal(cleanVersion("1.6.0(@types/node@20.12.7)"), "1.6.0");
  assert.equal(cleanVersion("1.2.3_react@18.2.0"), "1.2.3");
  assert.equal(cleanVersion("5.0.0-beta.1"), "5.0.0-beta.1");
  for (const v of ["link:../x", "workspace:*", "0.0.0-use.local", "latest", null]) assert.equal(cleanVersion(v), null, String(v));
  assert.deepEqual(parseJsonc('{ "a": [1, 2,], // c\n "b": "x,}", /* d */ }'), { a: [1, 2], b: "x,}" });
  assert.deepEqual(parseYamlMappings("a:\n  'b@c':\n    d: e # note\n  - skipped\n  f: \"g\"\n"), { a: { "b@c": { d: "e" }, f: "g" } });
  for (const yes of ["codegen", "codegen:watch", "generate", "db:generate", "gen:api", "prepare"]) assert.ok(isCodegenScript(yes), yes);
  for (const no of ["build", "gen", "general", "prepublish", "test"]) assert.ok(!isCodegenScript(no), no);
  assert.deepEqual(parseArgs(["--project", "x", "--match", "a", "--match", "b", "--bogus"]), { project: "x", match: ["a", "b"], problems: ['unknown argument "--bogus"'] });
});

// ---------------------------------------------------------------------------
// Review round 1
// ---------------------------------------------------------------------------

const facts1 = (files) => collectFacts("/p", { reader: memoryReader(files), git: NO_GIT, catalogPatterns: [] });

test("yarn berry: a header with several descriptors in one quoted string, two versions of the package, scoped names", () => {
  const lock = [
    "__metadata:", "  version: 8", "",
    '"react@npm:^17.0.0":', "  version: 17.0.2", "",
    '"react@npm:^18.0.0, react@npm:^18.1.0":', "  version: 18.3.1", "",
    '"@types/react@npm:^17.0.0":', "  version: 17.0.80", "",
    '"@types/react@npm:^18.0.0, @types/react@npm:^18.2.0":', "  version: 18.3.3", "",
    '"pinned@npm:1.0.0":', "  version: 1.0.0", "",
  ].join("\n");
  const facts = facts1({
    "package.json": '{"dependencies":{"react":"^18.1.0","@types/react":"^18.2.0","pinned":"1.0.0"}}',
    "yarn.lock": lock,
  });
  const deps = depsOf(facts, "package.json");
  assert.equal(deps.react.resolved, "18.3.1");
  assert.equal(deps["@types/react"].resolved, "18.3.3");
  assert.equal(deps.pinned.resolved, "1.0.0");
});

test("yarn classic: separately quoted descriptors still parse, with two versions of a scoped package", () => {
  const lock = [
    "# yarn lockfile v1", "",
    '"@babel/core@^7.0.0", "@babel/core@^7.24.0":', '  version "7.24.5"', "",
    '"@babel/core@^6.0.0":', '  version "6.26.3"', "",
    "lodash@^4.0.0, lodash@^4.17.0:", '  version "4.17.21"', "",
    "lodash@^3.0.0:", '  version "3.10.1"', "",
  ].join("\n");
  const deps = depsOf(facts1({ "package.json": '{"dependencies":{"@babel/core":"^7.24.0","lodash":"^4.17.0"}}', "yarn.lock": lock }), "package.json");
  assert.equal(deps["@babel/core"].resolved, "7.24.5");
  assert.equal(deps.lodash.resolved, "4.17.21");
});

test("yarn headers: classic, berry and mixed quoting give clean descriptors", () => {
  assert.deepEqual(yarnHeaderDescriptors('"react@npm:^18.0.0, react@npm:^18.1.0"'), [
    { name: "react", range: "npm:^18.0.0" }, { name: "react", range: "npm:^18.1.0" }]);
  assert.deepEqual(yarnHeaderDescriptors('"@babel/core@^7.0.0", "@babel/core@^7.24.0"'), [
    { name: "@babel/core", range: "^7.0.0" }, { name: "@babel/core", range: "^7.24.0" }]);
  assert.deepEqual(yarnHeaderDescriptors("lodash@^4.0.0, lodash@^4.17.0"), [
    { name: "lodash", range: "^4.0.0" }, { name: "lodash", range: "^4.17.0" }]);
});

test("a file named like an Object.prototype member is not a manifest", () => {
  const facts = facts1({ "package.json": "{}", constructor: "", toString: "", "a/hasOwnProperty": "", "a/__proto__": "" });
  assert.deepEqual(facts.manifests.map((m) => m.path), ["package.json"]);
});

test("EC-1: a skipped directory name is walked when a declared workspace glob points into it", () => {
  const npm = facts1({
    "package.json": '{"workspaces":["build/*","./tools/vendor/"]}',
    "build/a/package.json": "{}",
    "build/a/dist/package.json": "{}", // inside the package: the usual skip applies
    "tools/vendor/package.json": "{}",
    "dist/package.json": "{}",
    "node_modules/x/package.json": "{}",
  });
  assert.deepEqual(npm.manifests.map((m) => m.path), ["build/a/package.json", "package.json", "tools/vendor/package.json"]);
  const yarnObject = facts1({ "package.json": '{"workspaces":{"packages":["out/*"]}}', "out/x/package.json": "{}" });
  assert.deepEqual(yarnObject.manifests.map((m) => m.path), ["out/x/package.json", "package.json"]);
  const pnpm = facts1({
    "package.json": "{}",
    "pnpm-workspace.yaml": "packages:\n  - 'vendor/**'\n  - \"apps/*\"\n  - '!**/test/**'\n",
    "vendor/libs/one/package.json": "{}",
    "apps/web/package.json": "{}",
    "fixtures/package.json": "{}",
  });
  assert.deepEqual(pnpm.manifests.map((m) => m.path), ["apps/web/package.json", "package.json", "vendor/libs/one/package.json"]);
});

test("pnpm v9 alias: the aliased package's version is resolved", () => {
  const lock = [
    "lockfileVersion: '9.0'", "", "importers:", "", "  .:", "    dependencies:",
    "      react17:", "        specifier: npm:react@^17", "        version: react@17.0.2",
    "      '@my/ui':", "        specifier: npm:@scope/ui@^2", "        version: '@scope/ui@2.1.0(react@18.3.1)'",
    "      odd:", "        specifier: npm:odd@^1", "        version: not-a-version",
  ].join("\n");
  const deps = depsOf(facts1({ "package.json": '{"dependencies":{"react17":"npm:react@^17","@my/ui":"npm:@scope/ui@^2","odd":"npm:odd@^1"}}', "pnpm-lock.yaml": lock }), "package.json");
  assert.equal(deps.react17.resolved, "17.0.2");
  assert.equal(deps["@my/ui"].resolved, "2.1.0");
  assert.equal(deps.odd.resolved, null);
});

test("the schema's manifest kinds are the script's", () => {
  const kinds = SCHEMA.properties.manifests.items.properties.kind.enum;
  assert.deepEqual([...kinds].sort(), [...new Set(Object.values(MANIFEST_KINDS))].sort());
});
