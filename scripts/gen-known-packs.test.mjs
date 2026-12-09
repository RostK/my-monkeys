import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildKnownPacks, lineDiff, main, OUTPUT_RELATIVE, registryReader, serialise } from "./gen-known-packs.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** A throwaway repository: a marketplace and one plugin directory per entry. */
function fixtureRepo(plugins) {
  const root = mkdtempSync(join(tmpdir(), "gen-known-packs-"));
  mkdirSync(join(root, ".claude-plugin"), { recursive: true });
  mkdirSync(join(root, "plugins", "engineering-core", "data"), { recursive: true });
  const entries = [];
  for (const { name, description, registry } of plugins) {
    const dir = join(root, "plugins", name);
    mkdirSync(dir, { recursive: true });
    if (registry !== undefined) {
      mkdirSync(join(dir, "skills", "conventions"), { recursive: true });
      writeFileSync(join(dir, "skills", "conventions", "conventions.json"), typeof registry === "string" ? registry : JSON.stringify(registry));
    }
    entries.push({ name, source: `./plugins/${name}`, version: "1.0.0", description });
  }
  writeFileSync(join(root, ".claude-plugin", "marketplace.json"), JSON.stringify({ name: "fixture", plugins: entries }, null, 2));
  return root;
}

const roots = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
const quiet = () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  return vi.spyOn(console, "error").mockImplementation(() => {});
};

describe("buildKnownPacks (AC-17)", () => {
  it("keeps only entries with a registry, sorted by name, with name, description, detect, covers in that order", () => {
    const registries = {
      "./plugins/b-pack": { format: 1, covers: ["zod", { files: ["x.cfg"], name: "Inline", id: "inline-tech" }], detect: { files: ["a.cfg"], dependencies: ["zod"] }, targets: { zod: [4] } },
      "./plugins/a-pack": { format: 1 },
    };
    const { document, errors } = buildKnownPacks(
      { plugins: [
        { name: "b-pack", source: "./plugins/b-pack", description: "B" },
        { name: "core", source: "./plugins/core", description: "no registry" },
        { name: "a-pack", source: "./plugins/a-pack", description: "A" },
      ] },
      (source) => registries[source],
    );
    expect(errors).toEqual([]);
    expect(document.packs.map((p) => p.name)).toEqual(["a-pack", "b-pack"]);
    expect(document.packs[0]).toEqual({ name: "a-pack", description: "A", detect: { dependencies: [], files: [] }, covers: null });
    expect(Object.keys(document.packs[1])).toEqual(["name", "description", "detect", "covers"]);
    expect(Object.keys(document.packs[1].detect)).toEqual(["dependencies", "files"]);
    expect(document.packs[1].covers[1]).toEqual({ id: "inline-tech", name: "Inline", dependencies: [], files: ["x.cfg"] });
    expect(Object.keys(document.packs[1].covers[1])).toEqual(["id", "name", "dependencies", "files"]);
    expect(JSON.stringify(document)).not.toContain("targets");
  });

  it("refuses a description that names a pack skill id (lint-skills rule ids)", () => {
    const { document, errors } = buildKnownPacks(
      { plugins: [{ name: "x-pack", source: "./p", description: "Fills the language role with x-pack:typescript." }] },
      () => ({ format: 1 }),
    );
    expect(document).toBeUndefined();
    expect(errors.join("\n")).toMatch(/x-pack:typescript/);
  });

  it("reports an unreadable registry", () => {
    const { errors } = buildKnownPacks({ plugins: [{ name: "x-pack", source: "./p" }] }, () => { throw new Error("not valid JSON"); });
    expect(errors).toEqual(['plugins entry "x-pack": not valid JSON']);
  });
});

describe("registryReader", () => {
  it("rejects absolute and escaping sources, returns undefined for a plugin without a registry", () => {
    const root = fixtureRepo([{ name: "core", description: "c" }]);
    roots.push(root);
    const read = registryReader(root);
    expect(read("./plugins/core")).toBeUndefined();
    expect(() => read("../elsewhere")).toThrow(/outside/);
    expect(() => read(resolve(root))).toThrow(/repo-relative/);
  });
});

describe("lineDiff", () => {
  it("lists added and removed lines only", () => {
    expect(lineDiff("a\nb\nc", "a\nx\nc")).toEqual(["+ x", "- b"]);
    expect(lineDiff("", "a")).toEqual(["+ a"]);
  });
});

describe("main() write and --check", () => {
  it("writes the file, is then a no-op, and --check fails with a diff once a registry changes", () => {
    const root = fixtureRepo([
      { name: "engineering-core", description: "core" },
      { name: "demo-pack", description: "Demo", registry: { format: 1, detect: { dependencies: ["demo"] }, covers: ["demo"] } },
    ]);
    roots.push(root);
    const err = quiet();
    expect(main(["--check"], root)).toBe(1); // missing
    expect(main([], root)).toBe(0);
    const written = readFileSync(join(root, OUTPUT_RELATIVE), "utf8");
    expect(JSON.parse(written).packs).toEqual([{ name: "demo-pack", description: "Demo", detect: { dependencies: ["demo"], files: [] }, covers: ["demo"] }]);
    expect(main(["--check"], root)).toBe(0);
    // CRLF checkouts are still clean.
    writeFileSync(join(root, OUTPUT_RELATIVE), written.replace(/\n/g, "\r\n"));
    expect(main(["--check"], root)).toBe(0);

    writeFileSync(join(root, "plugins", "demo-pack", "skills", "conventions", "conventions.json"), JSON.stringify({ format: 1, detect: { dependencies: ["demo", "demo-cli"] }, covers: ["demo"] }));
    err.mockClear();
    expect(main(["--check"], root)).toBe(1);
    const printed = err.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(printed).toMatch(/out of date/);
    expect(printed).toMatch(/\+\s+"demo-cli"/);
    expect(readFileSync(join(root, OUTPUT_RELATIVE), "utf8").replace(/\r\n/g, "\n")).toBe(written); // --check never writes
  });

  it("fails on a malformed registry and writes nothing", () => {
    const root = fixtureRepo([{ name: "bad-pack", description: "Bad", registry: "{ not json" }]);
    roots.push(root);
    quiet();
    expect(main([], root)).toBe(1);
    expect(existsSync(join(root, OUTPUT_RELATIVE))).toBe(false);
  });
});

describe("the committed file", () => {
  it("is what the generator produces from this repository (check:known-packs)", () => {
    const run = spawnSync(process.execPath, [join(REPO_ROOT, "scripts", "gen-known-packs.mjs"), "--check"], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
  });

  it("lists the four packs, each with detect and covers", () => {
    const doc = JSON.parse(readFileSync(join(REPO_ROOT, OUTPUT_RELATIVE), "utf8"));
    expect(doc.packs.map((p) => p.name)).toEqual(["node-backend-pack", "react-next-pack", "typescript-pack", "zod-pack"]);
    for (const p of doc.packs) {
      expect(p.detect.dependencies.length + p.detect.files.length).toBeGreaterThan(0);
      expect(Array.isArray(p.covers) && p.covers.length > 0).toBe(true);
    }
    expect(serialise(doc)).toBe(readFileSync(join(REPO_ROOT, OUTPUT_RELATIVE), "utf8").replace(/\r\n/g, "\n"));
  });
});
