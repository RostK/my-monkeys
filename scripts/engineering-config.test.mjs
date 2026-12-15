// Conformance tests for the project config reader (SPEC-04 AC-1…AC-9, AC-11, AC-12, AC-17,
// AC-32, AC-34, AC-36, AC-39). Run with `npm run test:config` (node --test).
//
// Every fixture under scripts/fixtures/engineering-config/<case>/ runs against the
// canonical reader AND each plugin copy. A case directory holds:
//   engineering.json  the config file (raw; may be malformed on purpose). Optional.
//   env.json          env vars for the run. Optional.
//   layout.json       { git?: bool (default true), gitFile?: bool, session?: "<rel dir>",
//                       configAt?: "<rel dir>" (default "."), dirs?: [...],
//                       files?: { "<rel path>": <json> } }. Optional.
//   expected.json     { configFile, projectRoot, schemaValid (true|false|null when there is
//                       no file), diagnostics: [{level, key}], ignoredFiles?, values?,
//                       source?, outsideProject? } — values/source/outsideProject list only
//                       what differs from the defaults written out below. "<root>" stands
//                       for the temporary repository root.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import Ajv from "ajv";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CANONICAL = join(REPO, "scripts", "lib", "engineering-config.mjs");
const COPIES = [
  join(REPO, "plugins", "sdd-engineering", "scripts", "engineering-config.mjs"),
  join(REPO, "plugins", "engineering-core", "scripts", "engineering-config.mjs"),
];
const FIXTURES = join(REPO, "scripts", "fixtures", "engineering-config");
const SCHEMA = JSON.parse(readFileSync(join(REPO, "schemas", "engineering-config.schema.json"), "utf8"));
const SNAPSHOT = JSON.parse(readFileSync(join(FIXTURES, "v1-keys.snapshot.json"), "utf8"));
const DOC = join(REPO, "docs", "ENGINEERING-CONFIG.md");

const readers = [CANONICAL, ...COPIES];
const rel = (p) => p.slice(REPO.length + 1).replace(/\\/g, "/");
const sha256 = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

const PATH_KEYS = ["sdd.specDir", "sdd.planDir", "sdd.retroDir", "sdd.telemetryLedger", "insights.path"];

// The defaults, written out by hand (not taken from the reader).
function defaultValues(projectRoot) {
  return {
    "sdd.specDir": join(projectRoot, "specs"),
    "sdd.planDir": join(projectRoot, "plans"),
    "sdd.retroDir": join(projectRoot, "retros"),
    "sdd.telemetryLedger": null,
    "sdd.worktrees.mode": "isolated",
    "sdd.worktrees.setup": [],
    "review.gate": "enforce",
    "review.baseBranch": null,
    "review.gatedCommands": ["git push", "gh pr create", "gh pr merge"],
    "review.extraSkills": [],
    "review.routing": [],
    "review.waivers": [],
    "insights.nudge": true,
    "insights.target": "learnings",
    "insights.path": "LEARNINGS.md",
    "packs": null,
    "roles": {},
    "review.critical": [],
    "sdd.specFileName": "SPEC-{id}-{date}-{slug}.md",
    "sdd.specIndex": true,
    "sdd.specApproval": "auto",
    "sdd.designReview": "off",
    "agents": {},
  };
}

/** Replace "<root>…" strings in expected data with real absolute paths. */
function materialize(value, root) {
  if (typeof value === "string" && value.startsWith("<root>")) return resolve(root + value.slice("<root>".length));
  if (Array.isArray(value)) return value.map((v) => materialize(v, root));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, materialize(v, root)]));
  }
  return value;
}

function buildProject(caseDir) {
  const layout = existsSync(join(caseDir, "layout.json"))
    ? JSON.parse(readFileSync(join(caseDir, "layout.json"), "utf8"))
    : {};
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "engcfg-")));
  const repo = join(root, "repo");
  mkdirSync(repo);
  if (layout.git !== false) {
    if (layout.gitFile) writeFileSync(join(repo, ".git"), "gitdir: ../elsewhere/.git/worktrees/x\n");
    else mkdirSync(join(repo, ".git"));
  }
  if (existsSync(join(caseDir, "engineering.json"))) {
    const dir = join(repo, layout.configAt || ".", ".claude");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "engineering.json"), readFileSync(join(caseDir, "engineering.json")));
  }
  for (const d of layout.dirs || []) mkdirSync(join(repo, d), { recursive: true });
  for (const [p, content] of Object.entries(layout.files || {})) {
    mkdirSync(dirname(join(repo, p)), { recursive: true });
    writeFileSync(join(repo, p), JSON.stringify(content, null, 2));
  }
  const session = join(repo, layout.session || ".");
  mkdirSync(session, { recursive: true });
  return { tmp: root, repo, session };
}

const cases = readdirSync(FIXTURES, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

test("the fixture set covers the cases PLAN-04 T1 names", () => {
  for (const name of [
    "absent", "full", "env-wins", "env-list-json", "env-list-plain", "malformed-json", "bad-version",
    "wrong-type-one-key", "unknown-keys", "schema-key", "outside-project", "found-at-git-root",
    "package-file-ignored", "package-file-only", "no-git-session-file", "no-git-no-file", "retro-dir",
    "waivers", "packs-roles-critical", "packs-roles-invalid", "spec-naming-agents", "spec-naming-agents-invalid",
  ]) assert.ok(cases.includes(name), `missing fixture ${name}`);
});

for (const reader of readers) {
  const { resolveConfig } = await import(pathToFileURL(reader).href);
  for (const name of cases) {
    test(`${rel(reader)} · ${name}`, () => {
      const caseDir = join(FIXTURES, name);
      const expected = JSON.parse(readFileSync(join(caseDir, "expected.json"), "utf8"));
      const env = existsSync(join(caseDir, "env.json"))
        ? JSON.parse(readFileSync(join(caseDir, "env.json"), "utf8"))
        : {};
      const { tmp, repo, session } = buildProject(caseDir);
      try {
        const got = resolveConfig({ projectDir: session, env });
        const exp = materialize(expected, repo);
        assert.equal(got.readerVersion, SNAPSHOT.readerVersion);
        assert.equal(got.configFile, exp.configFile, "configFile");
        assert.equal(got.projectRoot, exp.projectRoot, "projectRoot");
        // repoRoot is the nearest directory with .git, or the session directory without one,
        // whether or not a config file exists.
        assert.equal(got.repoRoot, existsSync(join(repo, ".git")) ? repo : session, "repoRoot");
        assert.deepEqual(got.ignoredFiles, exp.ignoredFiles || [], "ignoredFiles");
        assert.deepEqual(got.values, { ...defaultValues(exp.projectRoot), ...(exp.values || {}) }, "values");
        const allDefault = Object.fromEntries(Object.keys(got.values).map((k) => [k, "default"]));
        assert.deepEqual(got.source, { ...allDefault, ...(exp.source || {}) }, "source");
        const notOutside = Object.fromEntries(PATH_KEYS.map((k) => [k, false]));
        assert.deepEqual(got.outsideProject, { ...notOutside, ...(exp.outsideProject || {}) }, "outsideProject");
        const diag = (list) => list.map((d) => `${d.level}:${d.key}`).sort();
        assert.deepEqual(diag(got.diagnostics), diag(exp.diagnostics), "diagnostics");
        for (const d of got.diagnostics) {
          assert.ok(typeof d.message === "string" && d.message.length > 0);
          if (d.key && d.level !== "info") assert.ok(d.message.includes(d.key) || (d.message.includes("=")), d.message);
          if (d.file) assert.ok(d.message.includes(d.file), `message names the file: ${d.message}`);
        }
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    });
  }
}

test("AC-4: the schema compiles (draft-07) and each fixture file validates as labelled", () => {
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(SCHEMA);
  for (const name of cases) {
    const file = join(FIXTURES, name, "engineering.json");
    const { schemaValid } = JSON.parse(readFileSync(join(FIXTURES, name, "expected.json"), "utf8"));
    if (!existsSync(file)) {
      assert.equal(schemaValid, null, `${name}: no file, schemaValid must be null`);
      continue;
    }
    let doc;
    try { doc = JSON.parse(readFileSync(file, "utf8")); } catch { doc = undefined; }
    const valid = doc !== undefined && validate(doc);
    assert.equal(valid, schemaValid, `${name}: ${JSON.stringify(validate.errors)}`);
  }
});

test("AC-4: every schema key has a description; sections are closed, the top level is open", () => {
  const walk = (node, path) => {
    for (const [name, sub] of Object.entries(node.properties || {})) {
      assert.ok(sub.description, `${path}${name} has no description`);
      if (sub.properties) {
        assert.equal(sub.additionalProperties, false, `${path}${name} must be closed`);
        walk(sub, `${path}${name}.`);
      }
    }
  };
  walk(SCHEMA, "");
  assert.notEqual(SCHEMA.additionalProperties, false);
});

/** Leaf keys of the schema, as dotted names; `packs`, `roles` and `agents` sit at the top level. */
function schemaKeys() {
  const out = ["packs", "roles", "agents"];
  for (const name of out) assert.ok(SCHEMA.properties[name], `schema has no top-level ${name}`);
  const walk = (node, prefix) => {
    for (const [name, sub] of Object.entries(node.properties || {})) {
      if (sub.properties) walk(sub, `${prefix}${name}.`);
      else out.push(`${prefix}${name}`);
    }
  };
  for (const section of ["sdd", "review", "insights"]) walk(SCHEMA.properties[section], `${section}.`);
  return out.sort();
}

test("P-5: the reader's KEYS equal the schema's keys", async () => {
  const { KEYS } = await import(pathToFileURL(CANONICAL).href);
  assert.deepEqual(KEYS.map((k) => k.key).sort(), schemaKeys());
});

test("AC-39: KEYS keep every v1 key unchanged; additions need a higher readerVersion", async () => {
  const { KEYS, READER_VERSION } = await import(pathToFileURL(CANONICAL).href);
  const now = new Map(KEYS.map((k) => [k.key, k]));
  for (const old of SNAPSHOT.keys) {
    const cur = now.get(old.key);
    assert.ok(cur, `v1 key ${old.key} was removed`);
    assert.deepEqual({ ...cur }, old, `v1 key ${old.key} changed`);
  }
  const added = KEYS.filter((k) => !SNAPSHOT.keys.some((o) => o.key === k.key));
  if (added.length > 0) {
    assert.ok(READER_VERSION > SNAPSHOT.readerVersion, `keys added (${added.map((k) => k.key)}) without raising readerVersion`);
  } else {
    assert.equal(READER_VERSION, SNAPSHOT.readerVersion, "readerVersion changed but the snapshot did not");
  }
});

test("AC-34: the keys in docs/ENGINEERING-CONFIG.md's key table equal the schema's keys", () => {
  const doc = readFileSync(DOC, "utf8");
  const start = doc.indexOf("<!-- keys:start -->");
  const end = doc.indexOf("<!-- keys:end -->");
  assert.ok(start >= 0 && end > start, "the doc marks its key table with <!-- keys:start --> / <!-- keys:end -->");
  const keys = [...doc.slice(start, end).matchAll(/^\|\s*`([a-z]+(?:\.[A-Za-z.]+)?)`/gm)].map((m) => m[1]).sort();
  assert.deepEqual(keys, schemaKeys());
});

test("AC-11: every plugin copy is byte-identical to the canonical reader", () => {
  const want = sha256(CANONICAL);
  for (const copy of COPIES) assert.equal(sha256(copy), want, `${rel(copy)} differs; run npm run sync:config-reader`);
});

test("AC-12: the CLI prints the resolved config with readerVersion, configFile and sources", () => {
  const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), "engcfg-cli-")));
  try {
    mkdirSync(join(tmp, ".git"));
    mkdirSync(join(tmp, ".claude"));
    writeFileSync(join(tmp, ".claude", "engineering.json"), JSON.stringify({ version: 1, sdd: { specDir: "docs/specs" } }));
    for (const reader of readers) {
      const env = { ...process.env, CLAUDE_PROJECT_DIR: "" };
      for (const spec of SNAPSHOT.keys) if (spec.env) delete env[spec.env];
      const out = execFileSync(process.execPath, [reader, "resolve", "--project", tmp], { encoding: "utf8", env });
      const got = JSON.parse(out);
      assert.equal(got.readerVersion, SNAPSHOT.readerVersion);
      assert.equal(got.configFile, join(tmp, ".claude", "engineering.json"));
      assert.equal(got.values["sdd.specDir"], join(tmp, "docs", "specs"));
      assert.equal(got.source["sdd.specDir"], "file");
      assert.equal(got.source["sdd.planDir"], "default");
      assert.deepEqual(Object.keys(got.values).sort(), SNAPSHOT.keys.map((k) => k.key).sort());
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("the reader spawns no process (AC-36) and imports Node built-ins only (P-1)", () => {
  const src = readFileSync(CANONICAL, "utf8");
  assert.ok(!/child_process/.test(src), "must not import child_process");
  for (const m of src.matchAll(/^import .* from "([^"]+)";$/gm)) assert.ok(m[1].startsWith("node:"), m[1]);
});
