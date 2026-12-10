#!/usr/bin/env node
// repo-facts: the deterministic facts collector of engineering-core:setup (SPEC-06 AC-1…AC-5,
// EC-1, EC-2, EC-4, EC-9). Schema: schemas/repo-facts.schema.json in the marketplace repository.
//
// It reads the project and prints one JSON document describing it: dependency manifests and
// their declared dependencies (with the lockfile's resolved version), the lockfile kind, named
// config files, codegen-like package scripts, gitignored directories those scripts write to,
// the git remote host KIND and default branch, the instruction / ADR / learnings files, and the
// SPEC-*.md / PLAN-*.md files with their directories.
//
// Guarantees:
//   - No network, no LLM, no writes, and no project script is executed. The only processes
//     started are `git config --get remote.origin.url` and
//     `git symbolic-ref refs/remotes/origin/HEAD`, both read-only and offline.
//   - The remote URL never leaves gitFacts(): only its host kind does (AC-5).
//   - Bounded cost (EC-9): source files are never read. Manifests, LEARNINGS.md and
//     SPEC-*/PLAN-* files are found by a directory listing walk at most WALK_MAX_DEPTH
//     directories deep and WALK_MAX_DIRS directories in total, which never enters dot
//     directories, symlinked directories or the WALK_SKIP names (node_modules, build output…),
//     except that a WALK_SKIP name other than node_modules is entered when a workspace glob
//     the root declares (package.json `workspaces`, pnpm-workspace.yaml `packages`) points
//     into it (EC-1). The depth and count bounds still apply.
//     Config files are matched only against the entries of the project root and of each
//     manifest's directory.
//   - Only declared dependencies get a resolved version (EC-2): the lockfile is looked up by
//     the declared names, never listed.
//   - Output paths are relative to the project root with `/` separators, and every list is
//     sorted, so the same tree gives the same bytes.
//
// Dependency-free (Node built-ins only). Every file read is parsed as data.
//
// CLI:     node repo-facts.mjs [--project <dir>] [--match <glob>]...
//          The project root is the SPEC-04 reader's `projectRoot` (engineering-config.mjs beside
//          this script). Prints the facts document; exit 0 (1 only if the collector crashes).
// Library: import { collectFacts, FACTS_VERSION, hostKindOf, fsReader, gitReader,
//                   loadCatalogPatterns, BUILTIN_CONFIG_PATTERNS } from "./repo-facts.mjs";

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { globToRegExp } from "./resolve-conventions.mjs";

/** Raised when a field changes meaning or is removed; adding a field does not raise it. */
export const FACTS_VERSION = 1;

/** The walk bound (EC-9): directories deeper than this below the root are not listed. */
export const WALK_MAX_DEPTH = 4;
/** The walk bound (EC-9): at most this many directories are listed in all. */
export const WALK_MAX_DIRS = 2000;
/** Directory names the walk never enters (besides every name starting with "."). */
export const WALK_SKIP = Object.freeze([
  "node_modules", "bower_components", "vendor", "dist", "build", "out", "target", "coverage",
  "tmp", "temp", "venv", "__pycache__", "__fixtures__", "fixtures", "testdata",
]);
/** A file larger than this is not read (a lockfile of a very large monorepo still fits). */
const MAX_READ_BYTES = 64 * 1024 * 1024;

/** Manifest file name -> ecosystem kind. Only `npm` manifests are parsed (AC-3). */
export const MANIFEST_KINDS = Object.freeze({
  "package.json": "npm",
  "go.mod": "go",
  "pyproject.toml": "python",
  "requirements.txt": "python",
  "setup.py": "python",
  "Pipfile": "python",
  "Cargo.toml": "cargo",
  "Gemfile": "ruby",
  "composer.json": "composer",
  "pom.xml": "maven",
  "build.gradle": "gradle",
  "build.gradle.kts": "gradle",
  "mix.exs": "elixir",
  "pubspec.yaml": "dart",
  "Package.swift": "swift",
  "deno.json": "deno",
});

const DEPENDENCY_GROUPS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

/** Lockfiles at the project root, in the order they are preferred when several exist. */
const JS_LOCKFILES = [
  ["pnpm-lock.yaml", "pnpm"],
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
  ["yarn.lock", "yarn"],
  ["npm-shrinkwrap.json", "npm"],
  ["package-lock.json", "npm"],
];
/** Lockfiles of ecosystems this script does not read: reported with kind "unknown". */
const OTHER_LOCKFILES = [
  "Cargo.lock", "Gemfile.lock", "Pipfile.lock", "composer.lock", "deno.lock", "go.sum", "gradle.lockfile",
  "mix.lock", "pdm.lock", "poetry.lock", "pubspec.lock", "uv.lock",
];

/**
 * Config files matched in the project root and in each manifest directory (AC-2's list first).
 * A pattern ending in "/" matches directories only; others match files and directories. A
 * pattern may name a fixed parent directory (".github/workflows/"); its last segment is a glob.
 */
export const BUILTIN_CONFIG_PATTERNS = Object.freeze([
  "playwright.config.*", ".storybook/", "codegen.{ts,yml,yaml}", "vitest.config.*", "jest.config.*",
  "next.config.*", "drizzle.config.*", "tsconfig*.json",
  "vite.config.*", "cypress.config.*", "eslint.config.*", ".eslintrc*", "biome.json", "biome.jsonc",
  ".prettierrc*", "prettier.config.*", "tailwind.config.*", "postcss.config.*", "turbo.json", "nx.json",
  "pnpm-workspace.yaml", ".yarnrc.yml", "lerna.json", "docker-compose*.yml", "compose.yaml", "Dockerfile",
  ".gitlab-ci.yml", ".github/workflows/", ".husky/", ".nvmrc", ".node-version", ".tool-versions",
]);

/** ADR directories, in the order they are looked for; the first that exists is reported. */
export const ADR_DIRS = Object.freeze([
  "docs/adr", "docs/adrs", "docs/decisions", "docs/architecture/decisions", "doc/adr", "doc/adrs",
  "doc/decisions", "adr", "adrs", "decisions", "architecture/decisions",
]);

/** Directories never reported as generated even when a script names them. */
const NEVER_GENERATED = new Set(["node_modules", ".git"]);

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
/** obj[key] when it is the object's own property (lockfile keys are package names). */
const own = (obj, key) => (Object.hasOwn(obj, key) ? obj[key] : undefined);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const joinRel = (dir, name) => (dir && name ? `${dir}/${name}` : dir || name);
const dirOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const baseOf = (path) => path.slice(path.lastIndexOf("/") + 1);
const sortedUnique = (list) => [...new Set(list)].sort(cmp);

// ---------------------------------------------------------------------------
// File reader: the only way the collector sees the tree. Paths are root-relative, "/"-separated.
// ---------------------------------------------------------------------------

/**
 * The real file system under `root`.
 * `list(dir)` -> [{ name, dir, link }] sorted by name, or null; `read(file)` -> text or null.
 */
export function fsReader(root) {
  const abs = (rel) => (rel === "" ? root : join(root, ...rel.split("/")));
  return {
    list(rel) {
      let entries;
      try {
        entries = readdirSync(abs(rel), { withFileTypes: true });
      } catch {
        return null;
      }
      const out = [];
      for (const e of entries) {
        const link = e.isSymbolicLink();
        let dir = e.isDirectory();
        if (link) {
          try { dir = statSync(join(abs(rel), e.name)).isDirectory(); } catch { continue; }
        }
        out.push({ name: e.name, dir, link });
      }
      return out.sort((a, b) => cmp(a.name, b.name));
    },
    read(rel) {
      try {
        const s = statSync(abs(rel));
        if (!s.isFile() || s.size > MAX_READ_BYTES) return null;
        return readFileSync(abs(rel), "utf8").replace(/^﻿/, "");
      } catch {
        return null;
      }
    },
  };
}

/** Caches listings so the root and manifest directories are listed once. */
function cachedReader(reader) {
  const lists = new Map();
  return {
    list(rel) {
      if (!lists.has(rel)) lists.set(rel, reader.list(rel));
      return lists.get(rel);
    },
    read: (rel) => reader.read(rel),
  };
}

const entryOf = (reader, path) => (reader.list(dirOf(path)) || []).find((e) => e.name === baseOf(path)) || null;

// ---------------------------------------------------------------------------
// The bounded walk (EC-9)
// ---------------------------------------------------------------------------

const SPEC_FILE = /^SPEC-.*\.md$/;
const PLAN_FILE = /^PLAN-.*\.md$/;
const isManifestName = (name) => Object.hasOwn(MANIFEST_KINDS, name);
const wanted = (name) => isManifestName(name) || name === "LEARNINGS.md" || SPEC_FILE.test(name) || PLAN_FILE.test(name);

/**
 * The workspace globs the root declares: package.json `workspaces` (an array, or yarn's
 * `{ packages: [...] }`) and pnpm-workspace.yaml `packages`. Negated globs are dropped.
 */
function workspaceGlobs(reader) {
  const globs = [];
  try {
    const doc = JSON.parse(reader.read("package.json") ?? "");
    const list = Array.isArray(doc?.workspaces) ? doc.workspaces : doc?.workspaces?.packages;
    if (Array.isArray(list)) globs.push(...list);
  } catch { /* no root manifest, or malformed: no workspaces */ }
  const pnpm = reader.read("pnpm-workspace.yaml");
  if (pnpm !== null) {
    let inside = false;
    for (const raw of pnpm.split(/\r?\n/)) {
      if (/^\S/.test(raw)) inside = /^packages:\s*$/.test(raw);
      else if (inside) {
        const m = /^\s+-\s+(.+?)\s*$/.exec(raw);
        if (m) globs.push(unquote(m[1].replace(/\s+#.*$/, "")));
      }
    }
  }
  return globs
    .filter((g) => typeof g === "string" && !g.trim().startsWith("!"))
    .map((g) => g.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, ""))
    .filter((g) => g !== "" && !g.split("/").includes(".."))
    .map((g) => g.split("/"));
}

/**
 * True when `path` (a directory) lies on a workspace glob, segment by segment: on the way to
 * a workspace package or the package directory itself, not below it (unless the glob has `**`).
 */
function onWorkspaceGlob(path, globs) {
  const segs = path.split("/");
  return globs.some((glob) => {
    for (let i = 0; i < segs.length; i += 1) {
      if (glob[i] === "**") return true;
      if (i >= glob.length || !globToRegExp(glob[i]).test(segs[i])) return false;
    }
    return true;
  });
}

/**
 * Breadth-first listing walk. Returns the root-relative paths of the files of interest.
 * A directory is entered when it is at most WALK_MAX_DEPTH deep, not a symlink, not a dot
 * directory, and its name is not in WALK_SKIP; a WALK_SKIP name other than node_modules is
 * still entered when a declared workspace glob points into it (EC-1: `build/*`, `vendor/**`).
 */
function walk(reader) {
  const globs = workspaceGlobs(reader);
  const found = [];
  const queue = [{ rel: "", depth: 0 }];
  let listed = 0;
  while (queue.length > 0 && listed < WALK_MAX_DIRS) {
    const { rel, depth } = queue.shift();
    listed += 1;
    for (const e of reader.list(rel) || []) {
      const path = joinRel(rel, e.name);
      if (e.dir) {
        const skipped = WALK_SKIP.includes(e.name) && (e.name === "node_modules" || !onWorkspaceGlob(path, globs));
        if (depth < WALK_MAX_DEPTH && !e.link && !e.name.startsWith(".") && !skipped) {
          queue.push({ rel: path, depth: depth + 1 });
        }
      } else if (wanted(e.name)) found.push(path);
    }
  }
  return found.sort(cmp);
}

// ---------------------------------------------------------------------------
// Manifests and lockfiles (AC-2, AC-3, EC-1, EC-2)
// ---------------------------------------------------------------------------

function readManifest(reader, path) {
  const kind = MANIFEST_KINDS[baseOf(path)];
  const record = { path, kind, parsed: false, dependencies: null };
  if (kind !== "npm") return { record };
  let doc;
  try {
    doc = JSON.parse(reader.read(path) ?? "");
  } catch {
    return { record };
  }
  if (!isObject(doc)) return { record };
  const dependencies = [];
  DEPENDENCY_GROUPS.forEach((group) => {
    if (!isObject(doc[group])) return;
    for (const [name, range] of Object.entries(doc[group])) {
      dependencies.push({ name, range: typeof range === "string" ? range : JSON.stringify(range), resolved: null, group });
    }
  });
  record.parsed = true;
  record.dependencies = dependencies;
  const scripts = isObject(doc.scripts)
    ? Object.entries(doc.scripts).filter(([, command]) => typeof command === "string")
    : [];
  return { record, name: typeof doc.name === "string" ? doc.name : null, scripts };
}

function findLockfile(reader) {
  const names = new Set((reader.list("") || []).filter((e) => !e.dir).map((e) => e.name));
  for (const [name, kind] of JS_LOCKFILES) if (names.has(name)) return { kind, path: name };
  for (const name of OTHER_LOCKFILES) if (names.has(name)) return { kind: "unknown", path: name };
  return { kind: null, path: null };
}

const VERSION = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)/;
/** "1.6.0(@types/node@20)" -> "1.6.0"; "link:../x", "workspace:*", "0.0.0-use.local" -> null. */
export function cleanVersion(value) {
  if (typeof value !== "string") return null;
  const m = VERSION.exec(value.trim());
  if (!m || m[1].endsWith("-use.local")) return null;
  return m[1];
}

function unquote(value) {
  const v = value.trim();
  if (v.length >= 2 && v[0] === "'" && v.at(-1) === "'") return v.slice(1, -1).replace(/''/g, "'");
  if (v.length >= 2 && v[0] === '"' && v.at(-1) === '"') {
    try { return JSON.parse(v); } catch { return v.slice(1, -1); }
  }
  return v;
}

/** `key: value` / `key:` with a plain or quoted key; null for anything else. */
function splitYamlKey(line) {
  let key;
  let rest;
  if (line[0] === "'" || line[0] === '"') {
    const q = line[0];
    let i = 1;
    key = "";
    while (i < line.length) {
      if (line[i] === q) {
        if (q === "'" && line[i + 1] === "'") { key += "'"; i += 2; continue; }
        break;
      }
      if (q === '"' && line[i] === "\\") { key += line[i + 1] ?? ""; i += 2; continue; }
      key += line[i];
      i += 1;
    }
    if (line[i + 1] !== ":") return null;
    rest = line.slice(i + 2);
  } else {
    const at = line.search(/:(\s|$)/);
    if (at <= 0) return null;
    key = line.slice(0, at);
    rest = line.slice(at + 1);
  }
  let value = rest.trim();
  if (value[0] !== "'" && value[0] !== '"') value = value.replace(/\s+#.*$/, "");
  return { key, value };
}

/**
 * The YAML subset pnpm lockfiles use for `importers`: nested block mappings with scalar values.
 * Sequences are skipped and flow collections are kept as their raw text.
 */
export function parseYamlMappings(text) {
  const root = {};
  const stack = [{ indent: -1, obj: root }];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line === "-" || line.startsWith("- ")) continue;
    const indent = raw.length - raw.trimStart().length;
    const kv = splitYamlKey(line);
    if (!kv) continue;
    while (stack.length > 1 && stack.at(-1).indent >= indent) stack.pop();
    const parent = stack.at(-1).obj;
    if (kv.value === "") {
      const child = {};
      parent[kv.key] = child;
      stack.push({ indent, obj: child });
    } else parent[kv.key] = unquote(kv.value);
  }
  return root;
}

/** Only the top-level sections the pnpm resolver reads are parsed. */
function pnpmResolver(text) {
  const keep = new Set(["importers", ...DEPENDENCY_GROUPS]);
  const lines = [];
  let inside = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/^\S/.test(raw) && !raw.startsWith("#")) inside = keep.has(raw.replace(/:.*$/, "").trim());
    if (inside) lines.push(raw);
  }
  const doc = parseYamlMappings(lines.join("\n"));
  // pnpm 6+ lists each project under `importers`; a single-project lockfile of pnpm 5 does not.
  const importers = isObject(doc.importers) ? doc.importers : { ".": doc };
  return ({ dir, name }) => {
    const importer = own(importers, dir === "" ? "." : dir);
    if (!isObject(importer)) return null;
    for (const group of DEPENDENCY_GROUPS) {
      const entry = isObject(importer[group]) ? own(importer[group], name) : undefined;
      if (entry === undefined) continue;
      if (!isObject(entry)) return cleanVersion(entry);
      // An alias (`specifier: npm:react@^17`) pins `version: react@17.0.2(peers)`.
      if (typeof entry.specifier === "string" && entry.specifier.startsWith("npm:")) return aliasVersion(entry.version);
      return cleanVersion(entry.version);
    }
    return null;
  };
}

/** "react@17.0.2", "/@scope/ui@2.1.0(react@18.3.1)" -> the version after the package name. */
function aliasVersion(value) {
  if (typeof value !== "string") return null;
  const plain = value.trim().replace(/^\//, "").replace(/\(.*$/, "");
  const at = plain.indexOf("@", 1);
  return at > 0 ? cleanVersion(plain.slice(at + 1)) : cleanVersion(plain);
}

function npmResolver(text) {
  const doc = JSON.parse(text);
  return ({ dir, name }) => {
    if (isObject(doc.packages)) {
      const entry = (dir && doc.packages[`${dir}/node_modules/${name}`]) || doc.packages[`node_modules/${name}`];
      return isObject(entry) ? cleanVersion(entry.version) : null;
    }
    // lockfileVersion 1: one flat tree for the root project.
    if (dir === "" && isObject(doc.dependencies) && isObject(own(doc.dependencies, name))) {
      return cleanVersion(doc.dependencies[name].version);
    }
    return null;
  };
}

function parseDescriptor(text) {
  const at = text.indexOf("@", 1);
  if (at <= 0) return null;
  return { name: text.slice(0, at), range: text.slice(at + 1) };
}

/** yarn.lock, classic (`version "1.2.3"`) and berry (`version: 1.2.3`). */
/**
 * A yarn.lock entry header (its trailing ":" removed) -> descriptors. Classic quotes each
 * descriptor (`"@a/b@^1", "@a/b@^1.2"`); berry quotes the whole list (`"a@npm:^1, a@npm:^1.2"`).
 * So: split on commas outside quotes, unquote each piece, then split each piece again.
 */
export function yarnHeaderDescriptors(header) {
  const pieces = [];
  let piece = "";
  let quoted = false;
  for (const ch of header) {
    if (ch === '"') quoted = !quoted;
    if (ch === "," && !quoted) {
      pieces.push(piece);
      piece = "";
    } else piece += ch;
  }
  pieces.push(piece);
  return pieces
    .flatMap((p) => unquote(p).split(","))
    .map((d) => d.trim())
    .filter(Boolean)
    .map(parseDescriptor)
    .filter(Boolean);
}

function yarnResolver(text) {
  const entries = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.trim() === "" || raw.startsWith("#")) continue;
    if (!/^\s/.test(raw)) {
      const header = raw.trimEnd().replace(/:$/, "");
      current = null;
      if (header === "__metadata") continue;
      current = { descriptors: yarnHeaderDescriptors(header), version: null };
      entries.push(current);
      continue;
    }
    const m = /^ {2}version:?\s+(.+)$/.exec(raw);
    if (current && m) current.version = unquote(m[1]);
  }
  // Indexed once: name -> versions, and "name\0range" -> version (berry ranges carry "npm:").
  const byName = new Map();
  const byDescriptor = new Map();
  for (const e of entries) {
    const version = cleanVersion(e.version);
    if (!version) continue;
    for (const d of e.descriptors) {
      if (!byName.has(d.name)) byName.set(d.name, new Set());
      byName.get(d.name).add(version);
      const key = `${d.name}\0${d.range}`;
      if (!byDescriptor.has(key)) byDescriptor.set(key, version);
    }
  }
  return ({ name, range }) => {
    const exact = byDescriptor.get(`${name}\0${range}`) ?? byDescriptor.get(`${name}\0npm:${range}`);
    if (exact) return exact;
    const versions = byName.get(name);
    return versions && versions.size === 1 ? [...versions][0] : null;
  };
}

/** JSON with comments and trailing commas (bun.lock). */
export function parseJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else if (c === ",") {
      let j = i + 1;
      for (;;) { // skip whitespace and comments to see what follows the comma
        if (/\s/.test(text[j] ?? "")) j += 1;
        else if (text.startsWith("//", j)) j = text.includes("\n", j) ? text.indexOf("\n", j) : text.length;
        else if (text.startsWith("/*", j)) j = text.includes("*/", j + 2) ? text.indexOf("*/", j + 2) + 2 : text.length;
        else break;
      }
      if (text[j] !== "}" && text[j] !== "]") out += c;
    } else out += c;
  }
  return JSON.parse(out);
}

/** bun.lock (text). A workspace's own pin is keyed `<package name>/<dependency>`. */
function bunResolver(text) {
  const doc = parseJsonc(text);
  const packages = isObject(doc.packages) ? doc.packages : {};
  return ({ packageName, name }) => {
    const entry = (packageName && own(packages, `${packageName}/${name}`)) || own(packages, name);
    if (!Array.isArray(entry) || typeof entry[0] !== "string") return null;
    const at = entry[0].lastIndexOf("@");
    return at > 0 ? cleanVersion(entry[0].slice(at + 1)) : null;
  };
}

const RESOLVERS = { pnpm: pnpmResolver, npm: npmResolver, yarn: yarnResolver, bun: bunResolver };

/** A function from a declared dependency to its pinned version, or null when it cannot tell. */
function lockResolver(reader, lockfile) {
  const make = RESOLVERS[lockfile.kind];
  if (!make || lockfile.path === "bun.lockb") return null; // bun.lockb is binary: kind only
  const text = reader.read(lockfile.path);
  if (text === null) return null;
  try {
    return make(text);
  } catch {
    return null; // an unreadable lockfile resolves nothing; its kind is still reported
  }
}

// ---------------------------------------------------------------------------
// Config files (AC-2)
// ---------------------------------------------------------------------------

/** The `files` patterns of the technology catalogue beside this script; [] when it is absent. */
export function loadCatalogPatterns(path = fileURLToPath(new URL("../data/known-technologies.json", import.meta.url))) {
  try {
    const doc = JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
    if (!isObject(doc) || !Array.isArray(doc.technologies)) return [];
    return doc.technologies.flatMap((t) => (isObject(t) && Array.isArray(t.files) ? t.files : [])).filter((f) => typeof f === "string" && f.trim() !== "");
  } catch {
    return [];
  }
}

function compilePattern(raw) {
  const pattern = raw.trim();
  const body = pattern.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
  const dirOnly = body.endsWith("/");
  const trimmed = body.replace(/\/+$/, "");
  if (trimmed === "") return null;
  const parent = dirOf(trimmed);
  if (/[*?{[]/.test(parent) || parent.split("/").includes("..")) return null; // no walk, no escape
  return { pattern, parent, dirOnly, regex: globToRegExp(baseOf(trimmed)) };
}

function matchConfigFiles(reader, baseDirs, patterns) {
  const compiled = sortedUnique(patterns.filter((p) => typeof p === "string")).map(compilePattern).filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const base of baseDirs) {
    for (const p of compiled) {
      const dir = joinRel(base, p.parent);
      for (const e of reader.list(dir) || []) {
        if ((p.dirOnly && !e.dir) || !p.regex.test(e.name)) continue;
        const path = joinRel(dir, e.name) + (e.dir ? "/" : "");
        const key = `${path}\n${p.pattern}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ path, pattern: p.pattern });
      }
    }
  }
  return out.sort((a, b) => cmp(a.path, b.path) || cmp(a.pattern, b.pattern));
}

// ---------------------------------------------------------------------------
// Scripts and generated directories (AC-2, best effort)
// ---------------------------------------------------------------------------

/** codegen | generate (anywhere in the name), gen:*, prepare. */
export const isCodegenScript = (name) => /codegen|generate/.test(name) || name.startsWith("gen:") || name === "prepare";

function gitignoreRules(reader, dirs) {
  const rules = [];
  for (const dir of dirs) {
    const text = reader.read(joinRel(dir, ".gitignore"));
    if (text === null) continue;
    for (const raw of text.split(/\r?\n/)) {
      let line = raw.trim();
      if (line === "" || line.startsWith("#")) continue;
      const negate = line.startsWith("!");
      if (negate) line = line.slice(1);
      line = line.replace(/\/+$/, "");
      const anchored = line.startsWith("/") || line.includes("/");
      line = line.replace(/^\/+/, "");
      if (line === "") continue;
      // An anchored pattern is matched from its .gitignore's directory; "_/" keeps it anchored.
      rules.push({ dir, negate, anchored, regex: globToRegExp(anchored ? `_/${line}` : line) });
    }
  }
  return rules;
}

function isIgnored(path, rules) {
  let ignored = false;
  for (const rule of rules) {
    if (rule.dir && !path.startsWith(`${rule.dir}/`)) continue;
    const rel = rule.dir ? path.slice(rule.dir.length + 1) : path;
    if (rule.regex.test(rule.anchored ? `_/${rel}` : rel)) ignored = !rule.negate;
  }
  return ignored;
}

function normalizeRel(path) {
  const out = [];
  for (const seg of path.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (out.length === 0) return null;
      out.pop();
    } else out.push(seg);
  }
  return out.join("/");
}

/** Path-like tokens of a script or config text that fall in a gitignored directory. */
function generatedDirsIn(text, base, rules) {
  const dirs = [];
  for (const token of text.match(/[A-Za-z0-9_.@/-]+/g) || []) {
    if (token.startsWith("/") || token.startsWith("-")) continue;
    const path = normalizeRel(joinRel(base, token));
    if (!path) continue;
    const segs = path.split("/");
    for (let i = 1; i <= segs.length; i += 1) {
      if (NEVER_GENERATED.has(segs[i - 1])) break;
      if (i === segs.length && segs[i - 1].includes(".") && !token.endsWith("/")) break; // a file
      const prefix = segs.slice(0, i).join("/");
      if (isIgnored(prefix, rules)) {
        dirs.push(prefix);
        break;
      }
    }
  }
  return dirs;
}

// ---------------------------------------------------------------------------
// Git (AC-5, EC-4): only the host kind and the default branch leave this section.
// ---------------------------------------------------------------------------

/** The real git, run in `cwd`. These are the only two processes this script starts. */
export function gitReader(cwd) {
  const run = (args) => {
    try {
      const out = execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
        timeout: 10000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
      }).trim();
      return out === "" ? null : out;
    } catch {
      return null;
    }
  };
  return {
    remoteUrl: () => run(["config", "--get", "remote.origin.url"]),
    originHead: () => run(["symbolic-ref", "refs/remotes/origin/HEAD"]),
  };
}

function remoteHost(url) {
  const scheme = /^([a-z][a-z0-9+.-]*):\/\/(?:[^@/]*@)?(\[[^\]]+\]|[^/:?#]+)/i.exec(url);
  if (scheme) return scheme[1].toLowerCase() === "file" ? null : scheme[2];
  const scp = /^(?:[^@/]+@)?([^/:]+):(?!\/)/.exec(url); // [user@]host:path
  if (scp && !/^[a-z]$/i.test(scp[1])) return scp[1]; // not a Windows drive letter
  return null; // a local path
}

/** github | gitlab when the host NAME says so, other for any other remote, none for no remote. */
export function hostKindOf(url) {
  if (typeof url !== "string" || url.trim() === "") return "none";
  const host = (remoteHost(url.trim()) || "").toLowerCase();
  if (host.includes("github")) return "github";
  if (host.includes("gitlab")) return "gitlab";
  return "other";
}

function gitFacts(git) {
  const hostKind = hostKindOf(git.remoteUrl());
  const head = git.originHead();
  const prefix = "refs/remotes/origin/";
  const defaultBranch = typeof head === "string" && head.startsWith(prefix) && head.length > prefix.length ? head.slice(prefix.length) : null;
  return { hostKind, defaultBranch };
}

// ---------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------

/**
 * Collects the facts of the project at `projectRoot`.
 * @param {string} projectRoot
 * @param {object} [options]
 * @param {string[]} [options.extraPatterns] more config-file globs (the CLI's --match)
 * @param {{list: Function, read: Function}} [options.reader] defaults to fsReader(projectRoot)
 * @param {{remoteUrl: Function, originHead: Function}} [options.git] defaults to gitReader(projectRoot)
 * @param {string[]} [options.catalogPatterns] defaults to loadCatalogPatterns()
 */
export function collectFacts(projectRoot, {
  extraPatterns = [],
  reader = fsReader(resolve(projectRoot)),
  git = gitReader(resolve(projectRoot)),
  catalogPatterns = loadCatalogPatterns(),
} = {}) {
  const files = cachedReader(reader);
  const found = walk(files);

  // Manifests (EC-1: every one) and their declared dependencies.
  const manifests = found.filter((p) => isManifestName(baseOf(p))).map((path) => ({ dir: dirOf(path), ...readManifest(files, path) }));
  const lockfile = findLockfile(files);
  const resolveVersion = lockfile.kind ? lockResolver(files, lockfile) : null;
  for (const m of manifests) {
    for (const dep of m.record.dependencies || []) {
      if (resolveVersion) {
        try {
          dep.resolved = resolveVersion({ dir: m.dir, packageName: m.name, name: dep.name, range: dep.range });
        } catch {
          dep.resolved = null;
        }
      }
    }
    m.record.dependencies?.sort((a, b) => cmp(a.name, b.name) || DEPENDENCY_GROUPS.indexOf(a.group) - DEPENDENCY_GROUPS.indexOf(b.group));
  }

  const baseDirs = sortedUnique(["", ...manifests.map((m) => m.dir)]);
  const configFiles = matchConfigFiles(files, baseDirs, [...BUILTIN_CONFIG_PATTERNS, ...catalogPatterns, ...extraPatterns]);

  const scripts = manifests
    .flatMap((m) => (m.scripts || []).filter(([name]) => isCodegenScript(name)).map(([name, command]) => ({ manifest: m.record.path, name, command, dir: m.dir })))
    .sort((a, b) => cmp(a.manifest, b.manifest) || cmp(a.name, b.name));

  const rules = gitignoreRules(files, baseDirs);
  const generated = scripts.flatMap((s) => generatedDirsIn(s.command, s.dir, rules));
  for (const c of configFiles) {
    if (c.path.endsWith("/") || !/^codegen\./.test(baseOf(c.path))) continue;
    generated.push(...generatedDirsIn(files.read(c.path) ?? "", dirOf(c.path), rules));
  }

  const rootEntry = (path) => entryOf(files, path);
  const isFile = (path) => { const e = rootEntry(path); return Boolean(e && !e.dir); };
  const isDir = (path) => { const e = rootEntry(path); return Boolean(e && e.dir); };
  const specFiles = found.filter((p) => SPEC_FILE.test(baseOf(p)));
  const planFiles = found.filter((p) => PLAN_FILE.test(baseOf(p)));
  const dirName = (p) => dirOf(p) || ".";

  return {
    factsVersion: FACTS_VERSION,
    manifests: manifests.map((m) => m.record).sort((a, b) => cmp(a.path, b.path)),
    lockfile,
    configFiles,
    scripts: scripts.map(({ manifest, name, command }) => ({ manifest, name, command })),
    generatedDirs: sortedUnique(generated),
    git: gitFacts(git),
    docs: {
      claudeMd: isFile("CLAUDE.md") || isFile(".claude/CLAUDE.md"),
      agentsMd: isFile("AGENTS.md"),
      rulesDir: isDir(".claude/rules"),
      adrDir: ADR_DIRS.find(isDir) ?? null,
      learnings: found.filter((p) => baseOf(p) === "LEARNINGS.md"),
    },
    sdd: {
      specDirs: sortedUnique(specFiles.map(dirName)),
      planDirs: sortedUnique(planFiles.map(dirName)),
      specFiles,
      planFiles,
    },
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

export function parseArgs(argv) {
  const out = { project: undefined, match: [], problems: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg === "--project" || arg === "--match") {
      if (value === undefined || value.startsWith("--")) {
        out.problems.push(`${arg} needs a value`);
        continue;
      }
      if (arg === "--project") out.project = value;
      else out.match.push(value);
      i += 1;
    } else out.problems.push(`unknown argument ${JSON.stringify(arg)}`);
  }
  return out;
}

/**
 * The repository root as the reader copy beside this script finds it (SPEC-04 AC-36): where the
 * config file is read from, also when it does not exist yet (`repoRoot`, SPEC-06 D-22).
 */
async function projectRootOf(projectDir) {
  try {
    const reader = await import(new URL("./engineering-config.mjs", import.meta.url).href);
    const config = reader.resolveConfig({ projectDir });
    return config.repoRoot ?? config.projectRoot;
  } catch (err) {
    process.stderr.write(`repo-facts: the project config reader failed (${err.message}); using the session directory\n`);
    return resolve(projectDir || process.env.CLAUDE_PROJECT_DIR || process.cwd());
  }
}

function isMain() {
  if (!process.argv[1]) return false;
  const norm = (p) => {
    let out = resolve(p);
    try { out = realpathSync.native(out); } catch { /* keep as is */ }
    return process.platform === "win32" ? out.toLowerCase() : out;
  };
  try {
    return norm(fileURLToPath(import.meta.url)) === norm(process.argv[1]);
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    const args = parseArgs(process.argv.slice(2));
    for (const problem of args.problems) process.stderr.write(`repo-facts: ${problem}; ignored\n`);
    const root = await projectRootOf(args.project);
    const facts = collectFacts(root, { extraPatterns: args.match });
    process.stdout.write(JSON.stringify(facts, null, 2) + "\n");
    process.exitCode = 0;
  } catch (err) {
    process.stderr.write(`repo-facts failed: ${err.message}\n`);
    process.exitCode = 1;
  }
}
