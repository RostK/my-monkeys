// Tests for the research eval seam (SPEC-06 AC-31, AC-34; PLAN-06 PD-3, §2a "PD-3, AC-31").
// Run with `node --test plugins/engineering-core/scripts/research-source.test.mjs`.
//
// Fixtures are written to a temp directory per test run; nothing touches the network.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FIXTURES_ENV, loadFixtures, mentions, run } from "./research-source.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "research-source.mjs");
const TMP = mkdtempSync(join(tmpdir(), "research-source-test-"));
after(() => rmSync(TMP, { recursive: true, force: true, maxRetries: 3 }));

const FIX = join(TMP, "fixtures");
mkdirSync(join(FIX, "research"), { recursive: true });
const put = (name, data) => writeFileSync(join(FIX, "research", name), typeof data === "string" ? data : JSON.stringify(data, null, 2));

put("playwright-a.json", {
  technology: "Playwright",
  category: "a",
  results: [{
    url: "https://example.test/playwright/skills", title: "Playwright skill", publisher: "Example Vendor",
    updated: "2026-10-01", targets: "1.x", license: "MIT", snippet: "A skill", content: "# Playwright skill\n",
  }],
});
put("playwright-c.json", {
  technology: "Playwright",
  category: "c",
  results: [
    { url: "https://example.test/eslint-plugin-playwright", title: "eslint-plugin-playwright", publisher: "Example", snippet: "lint rules" },
    { title: "no url, skipped" },
  ],
});
put("msw-b.json", {
  technology: "MSW",
  category: "b",
  results: [{ url: "https://example.test/msw/best-practices", title: "MSW best practices", publisher: "MSW", content: "Use handlers." }],
});
put("broken.json", "{ not json");
put("wrong-shape.json", { technology: "X", category: "z", results: [] });
writeFileSync(join(FIX, "research", "notes.txt"), "ignored");

const SEAM = { [FIXTURES_ENV]: FIX };

function treeHash(dir) {
  const h = createHash("sha256");
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { h.update(`d:${name}\n`); walk(p); } else h.update(`f:${name}:${readFileSync(p).toString("base64")}\n`);
    }
  };
  walk(dir);
  return h.digest("hex");
}

test("status reports the seam on and off", () => {
  assert.deepEqual(run(["status"], {}).result, { ok: true, command: "status", seam: false, script: SCRIPT });
  assert.deepEqual(run(["status"], { [FIXTURES_ENV]: "" }).result.seam, false);
  assert.equal(run(["status"], SEAM).result.seam, true);
  assert.equal(run(["status"], SEAM).exitCode, 0);
});

test("search and fetch refuse without the seam", () => {
  for (const argv of [["search", "Playwright best practices"], ["fetch", "https://example.test/playwright/skills"]]) {
    const { result, exitCode } = run(argv, {});
    assert.equal(exitCode, 1);
    assert.equal(result.ok, false);
    assert.equal(result.code, "no-seam");
  }
});

test("search groups every matching result by category and leaves content out", () => {
  const { result, exitCode } = run(["search", "playwright 1.x best practices security"], SEAM);
  assert.equal(exitCode, 0);
  assert.equal(result.query, "playwright 1.x best practices security");
  assert.deepEqual(Object.keys(result.categories), ["a", "b", "c", "d"]);
  assert.equal(result.categories.a.length, 1);
  assert.equal(result.categories.b.length, 0);
  assert.equal(result.categories.c.length, 1);
  assert.equal(result.categories.d.length, 0);
  const a = result.categories.a[0];
  assert.equal(a.url, "https://example.test/playwright/skills");
  assert.equal(a.publisher, "Example Vendor");
  assert.equal(a.updated, "2026-10-01");
  assert.equal(a.targets, "1.x");
  assert.equal(a.license, "MIT");
  assert.equal(a.technology, "Playwright");
  assert.equal("content" in a, false);
  assert.equal(result.categories.c[0].updated, null, "a missing field is null");
});

test("search matches whole words only and reports bad fixture files", () => {
  const none = run(["search", "Playwrights and MSWord"], SEAM).result;
  assert.deepEqual(none.categories, { a: [], b: [], c: [], d: [] });
  const msw = run(["search", "MSW 2.x guidance"], SEAM).result;
  assert.equal(msw.categories.b.length, 1);
  const files = msw.diagnostics.map((d) => d.file).sort();
  assert.ok(files.includes("research/broken.json"));
  assert.ok(files.includes("research/wrong-shape.json"));
  assert.ok(files.includes("research/playwright-c.json"), "a result without url is named");
  assert.equal(files.includes("research/notes.txt"), false);
});

test("mentions handles punctuation in technology names", () => {
  assert.equal(mentions("react-hook-form 7 best practices", "react-hook-form"), true);
  assert.equal(mentions("GraphQL codegen security", "graphql codegen"), true);
  assert.equal(mentions("graphql-codegenx", "graphql-codegen"), false);
});

test("fetch returns recorded content, or names what is missing", () => {
  const ok = run(["fetch", "https://example.test/playwright/skills"], SEAM);
  assert.equal(ok.exitCode, 0);
  assert.equal(ok.result.content, "# Playwright skill\n");
  assert.equal(ok.result.category, "a");
  assert.equal(run(["fetch", "https://example.test/eslint-plugin-playwright"], SEAM).result.code, "no-content");
  const missing = run(["fetch", "https://example.test/unknown"], SEAM);
  assert.equal(missing.exitCode, 1);
  assert.equal(missing.result.code, "not-recorded");
});

test("usage errors", () => {
  assert.equal(run([], SEAM).result.code, "usage");
  assert.equal(run(["search"], SEAM).result.code, "usage");
  assert.equal(run(["search", "a", "b"], SEAM).result.code, "usage");
  assert.equal(run(["status", "x"], SEAM).result.code, "usage");
  assert.equal(run(["install", "x"], SEAM).result.code, "usage");
});

test("a missing research directory gives empty results and a diagnostic", () => {
  const empty = join(TMP, "empty");
  mkdirSync(empty);
  const { entries, diagnostics } = loadFixtures(empty);
  assert.deepEqual(entries, []);
  assert.equal(diagnostics.length, 1);
});

test("the CLI prints JSON, sets the exit code, and writes nothing", () => {
  const before = treeHash(FIX);
  const out = execFileSync(process.execPath, [SCRIPT, "search", "Playwright security"], { env: { ...process.env, ...SEAM }, encoding: "utf8" });
  assert.equal(JSON.parse(out).categories.a.length, 1);
  let code = 0;
  try {
    const env = { ...process.env };
    delete env[FIXTURES_ENV];
    execFileSync(process.execPath, [SCRIPT, "search", "Playwright"], { env, encoding: "utf8", stdio: "pipe" });
  } catch (err) {
    code = err.status;
    assert.equal(JSON.parse(err.stdout).code, "no-seam");
  }
  assert.equal(code, 1);
  assert.equal(treeHash(FIX), before);
});
