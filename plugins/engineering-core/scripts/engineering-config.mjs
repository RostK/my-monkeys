#!/usr/bin/env node
// engineering-config: the one reader of the project config file `.claude/engineering.json`
// (SPEC-04). Normative reference: docs/ENGINEERING-CONFIG.md.
//
// CANONICAL SOURCE: scripts/lib/engineering-config.mjs in the my-monkeys repository.
// Each plugin that resolves config ships a byte-identical copy at
// plugins/<plugin>/scripts/engineering-config.mjs, written by
// `node scripts/sync-config-reader.mjs`. Edit the canonical file only; a repo test
// fails when a copy differs from it.
//
// Dependency-free on purpose (Node built-ins only): plugins ship no node_modules and
// hooks must start fast. No process is spawned, so a hook that must not run `git`
// can still read the config.
//
// Precedence, per key: env (set and non-empty) > file (present and valid) > default.
// The reader never throws for bad input: every problem becomes a diagnostic and the
// affected key falls back.
//
// Library:  import { resolveConfig, KEYS, READER_VERSION } from "./engineering-config.mjs";
//           resolveConfig({ projectDir?, env? }) -> { readerVersion, configFile, projectRoot,
//             repoRoot, ignoredFiles, values, source, outsideProject, diagnostics }
// CLI:      node engineering-config.mjs resolve [--project <dir>]
//           prints that object as JSON; the exit code is always 0, so callers read
//           `diagnostics`, not the exit code.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Raised whenever the key table grows (AC-39). Keys are never renamed or retyped. */
export const READER_VERSION = 3;

export const CONFIG_RELATIVE_PATH = ".claude/engineering.json";

export const DEFAULT_GATED_COMMANDS = Object.freeze(["git push", "gh pr create", "gh pr merge"]);

const INSIGHTS_PATH_DEFAULTS = Object.freeze({
  learnings: "LEARNINGS.md",
  file: null,
  rules: ".claude/rules",
  adr: "docs/adr",
});

/**
 * The v1 key table (P-5). `type` is one of: path, string, string[], boolean,
 * enum:<a>|<b>…, routing[], waiver[], roles, critical[], namePattern, agents. A `null` default means
 * "unset"; the comment on each such key says what unset resolves to.
 */
export const KEYS = Object.freeze([
  { key: "sdd.specDir", type: "path", default: "specs", env: "SDD_SPEC_DIR" },
  { key: "sdd.planDir", type: "path", default: "plans", env: "SDD_PLAN_DIR" },
  { key: "sdd.retroDir", type: "path", default: "retros", env: "SDD_RETRO_DIR" },
  // unset -> <retroDir>/ledger.jsonl when that directory exists, else null (no ledger).
  { key: "sdd.telemetryLedger", type: "path", default: null, env: "SDD_TELEMETRY_LEDGER" },
  { key: "sdd.worktrees.mode", type: "enum:isolated|sequential", default: "isolated", env: "SDD_WORKTREE_MODE" },
  { key: "sdd.worktrees.setup", type: "string[]", default: [], env: "SDD_WORKTREE_SETUP" },
  { key: "review.gate", type: "enum:off|ask|enforce", default: "enforce", env: "PR_SELF_REVIEW_GATE" },
  // unset -> null; pr-gate then tries main, origin/main, refs/remotes/origin/HEAD.
  { key: "review.baseBranch", type: "string", default: null, env: "PR_SELF_REVIEW_BASE" },
  { key: "review.gatedCommands", type: "string[]", default: [...DEFAULT_GATED_COMMANDS], env: "PR_GATE_COMMANDS" },
  { key: "review.extraSkills", type: "string[]", default: [], env: null },
  { key: "review.routing", type: "routing[]", default: [], env: null },
  { key: "review.waivers", type: "waiver[]", default: [], env: null },
  { key: "insights.nudge", type: "boolean", default: true, env: "INSIGHTS_NUDGE" },
  { key: "insights.target", type: "enum:learnings|file|rules|adr", default: "learnings", env: "INSIGHTS_TARGET" },
  // unset -> per target: learnings LEARNINGS.md, rules .claude/rules, adr docs/adr, file (required).
  // INSIGHTS_FILE overrides it only when the effective target is `learnings` (AC-30).
  { key: "insights.path", type: "path", default: null, env: "INSIGHTS_FILE" },
  // readerVersion 2 (SPEC-05 AC-11, AC-32). The reader checks their shape only; the merge with
  // the packs' registries is engineering-core's resolve-conventions.mjs.
  // unset -> null: every installed pack is active (SPEC-05 AC-12). [] means no pack.
  { key: "packs", type: "string[]", default: null, env: null },
  { key: "roles", type: "roles", default: {}, env: null },
  { key: "review.critical", type: "critical[]", default: [], env: null },
  // readerVersion 3. How write-spec names, indexes and approves a spec, and which model an
  // agent runs on. The reader checks their shape; the skills act on them.
  // A file name with {id} (the spec's number), and optionally {date} and {slug}.
  { key: "sdd.specFileName", type: "namePattern", default: "SPEC-{id}-{date}-{slug}.md", env: null },
  { key: "sdd.specIndex", type: "boolean", default: true, env: null },
  // auto: approved once no open question is left. user: approved only on the user's word.
  { key: "sdd.specApproval", type: "enum:auto|user", default: "auto", env: null },
  // required: run-plan builds a plan only once it carries a `Design review:` line.
  { key: "sdd.designReview", type: "enum:off|required", default: "off", env: null },
  // agent name -> { model }: the model the orchestrating skill passes when it launches that agent.
  { key: "agents", type: "agents", default: {}, env: null },
]);

/** Keys that sit at the top level of the file, outside sdd / review / insights. */
const TOP_LEVEL_KEYS = ["packs", "roles", "agents"];

const SECTIONS = {
  sdd: ["specDir", "planDir", "retroDir", "telemetryLedger", "worktrees", "specFileName", "specIndex", "specApproval", "designReview"],
  "sdd.worktrees": ["mode", "setup"],
  review: ["gate", "baseBranch", "gatedCommands", "extraSkills", "routing", "waivers", "critical"],
  insights: ["nudge", "target", "path"],
};

const INSIGHTS_TARGET_ENV_NOTE = "INSIGHTS_TARGET=file";

const RULE_ID =/^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*$/;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";
const clone = (v) => (v === null || typeof v !== "object" ? v : JSON.parse(JSON.stringify(v)));

/** Walk up from `start` to the nearest directory holding a `.git` entry (file or dir). */
function findRepoRoot(start) {
  let dir = start;
  for (;;) {
    if (existsSync(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function samePath(a, b) {
  const norm = (p) => {
    let out = resolve(p);
    try { out = realpathSync.native(out); } catch { /* keep as is */ }
    return process.platform === "win32" ? out.toLowerCase() : out;
  };
  return norm(a) === norm(b);
}

// ---- type checks shared by file and env values ----

function checkEnum(type, value) {
  const allowed = type.slice("enum:".length).split("|");
  return typeof value === "string" && allowed.includes(value) ? { ok: value } : { error: `must be one of ${allowed.join(", ")}` };
}

function checkStringList(value, { allowEmptyItems = false } = {}) {
  if (!Array.isArray(value)) return { error: "must be an array of strings" };
  for (const item of value) {
    if (typeof item !== "string") return { error: "must be an array of strings" };
    if (!allowEmptyItems && item.trim() === "") return { error: "must not contain empty strings" };
  }
  return { ok: value.map((s) => s.trim()) };
}

function checkMatch(match) {
  if (isNonEmptyString(match)) return [match];
  if (Array.isArray(match) && match.length > 0 && match.every(isNonEmptyString)) return [...match];
  return null;
}

/** Validates rows; drops invalid ones with a diagnostic each. Returns { ok, problems }. */
function checkRows(type, value) {
  if (!Array.isArray(value)) return { error: "must be an array" };
  const ok = [];
  const problems = [];
  value.forEach((row, i) => {
    if (!isObject(row)) {
      problems.push(`entry ${i} is not an object; ignored`);
      return;
    }
    const match = checkMatch(row.match);
    if (!match) {
      problems.push(`entry ${i}: "match" must be a glob or a non-empty array of globs; ignored`);
      return;
    }
    if (type === "routing[]") {
      const skills = checkStringList(row.skills);
      if (skills.error) {
        problems.push(`entry ${i}: "skills" ${skills.error}; ignored`);
        return;
      }
      const mode = row.mode === undefined ? "add" : row.mode;
      if (mode !== "add" && mode !== "replace") {
        problems.push(`entry ${i}: "mode" must be "add" or "replace"; ignored`);
        return;
      }
      ok.push({ match, skills: skills.ok, mode });
    } else {
      if (typeof row.rule !== "string" || !RULE_ID.test(row.rule)) {
        problems.push(`entry ${i}: "rule" must be a rule id such as core.missing-authz; ignored`);
        return;
      }
      if (!isNonEmptyString(row.reason)) {
        problems.push(`entry ${i} (${row.rule}): "reason" must be a non-empty string; ignored`);
        return;
      }
      ok.push({ rule: row.rule, match, reason: row.reason.trim() });
    }
  });
  return { ok, problems };
}

/** `roles`: an object of role name -> skill ids. A bad entry is dropped with a problem. */
function checkRoles(value) {
  if (!isObject(value)) return { error: "must be an object of role name to an array of skill ids" };
  const ok = {};
  const problems = [];
  for (const [role, skills] of Object.entries(value)) {
    const list = checkStringList(skills);
    if (role.trim() === "" || list.error) {
      problems.push(`entry ${JSON.stringify(role)} ${list.error || "has an empty role name"}; ignored`);
      continue;
    }
    ok[role] = list.ok;
  }
  return { ok, problems };
}

const NAME_PLACEHOLDERS = ["id", "date", "slug"];

/** `sdd.specFileName`: one file name with {id}, and no placeholder but {id}, {date}, {slug}. */
function checkNamePattern(value) {
  if (!isNonEmptyString(value)) return { error: "must be a non-empty string" };
  const name = value.trim();
  if (/[\\/]/.test(name)) return { error: "must be a file name, not a path (the directory is sdd.specDir)" };
  const used = [...name.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
  const unknown = used.find((p) => !NAME_PLACEHOLDERS.includes(p));
  if (unknown !== undefined) return { error: `has the unknown placeholder {${unknown}}; use {id}, {date} and {slug}` };
  if (used.filter((p) => p === "id").length !== 1) return { error: "must contain {id} exactly once" };
  return { ok: name };
}

/** `agents`: an object of agent name -> { model }. A bad entry is dropped with a problem. */
function checkAgents(value) {
  if (!isObject(value)) return { error: "must be an object of agent name to { model }" };
  const ok = {};
  const problems = [];
  for (const [agent, settings] of Object.entries(value)) {
    if (agent.trim() === "" || !isObject(settings)) {
      problems.push(`entry ${JSON.stringify(agent)} must be an object such as { "model": "opus" }; ignored`);
      continue;
    }
    if (settings.model !== undefined && !isNonEmptyString(settings.model)) {
      problems.push(`entry ${JSON.stringify(agent)}: "model" must be a non-empty string; ignored`);
      continue;
    }
    ok[agent.trim()] = settings.model === undefined ? {} : { model: settings.model.trim() };
  }
  return { ok, problems };
}

/** `review.critical`: rows { id, rule, roles? } or { disable: "<id>" }. */
function checkCritical(value) {
  if (!Array.isArray(value)) return { error: "must be an array" };
  const ok = [];
  const problems = [];
  value.forEach((row, i) => {
    if (!isObject(row)) {
      problems.push(`entry ${i} is not an object; ignored`);
      return;
    }
    if (row.disable !== undefined) {
      if (typeof row.disable !== "string" || !RULE_ID.test(row.disable)) {
        problems.push(`entry ${i}: "disable" must be a rule id such as node-backend.destructive-migration; ignored`);
        return;
      }
      ok.push({ disable: row.disable });
      return;
    }
    if (typeof row.id !== "string" || !RULE_ID.test(row.id)) {
      problems.push(`entry ${i}: "id" must be a rule id such as acme.unreviewed-export; ignored`);
      return;
    }
    if (!isNonEmptyString(row.rule)) {
      problems.push(`entry ${i} (${row.id}): "rule" must be a non-empty string; ignored`);
      return;
    }
    const roles = row.roles === undefined ? { ok: [] } : checkStringList(row.roles);
    if (roles.error) {
      problems.push(`entry ${i} (${row.id}): "roles" ${roles.error}; ignored`);
      return;
    }
    ok.push({ id: row.id, rule: row.rule.trim(), roles: roles.ok });
  });
  return { ok, problems };
}

function checkFileValue(spec, value) {
  const { type } = spec;
  if (type === "path" || type === "string") {
    return isNonEmptyString(value) ? { ok: value.trim() } : { error: "must be a non-empty string" };
  }
  if (type === "boolean") return typeof value === "boolean" ? { ok: value } : { error: "must be true or false" };
  if (type.startsWith("enum:")) return checkEnum(type, value);
  if (type === "string[]") return checkStringList(value);
  if (type === "roles") return checkRoles(value);
  if (type === "critical[]") return checkCritical(value);
  if (type === "namePattern") return checkNamePattern(value);
  if (type === "agents") return checkAgents(value);
  return checkRows(type, value);
}

function parseEnvValue(spec, raw) {
  const { type } = spec;
  const text = raw.trim();
  if (type === "path" || type === "string") return { ok: text };
  if (type === "boolean") {
    const v = text.toLowerCase();
    if (v === "0" || v === "false" || v === "no" || v === "off") return { ok: false };
    if (v === "1" || v === "true" || v === "yes" || v === "on") return { ok: true };
    return { error: "must be 0, 1, true or false" };
  }
  if (type.startsWith("enum:")) return checkEnum(type, text.toLowerCase());
  if (type === "string[]") {
    // AC-3: a JSON array of strings; anything that is not a JSON array is one entry.
    let parsed;
    try { parsed = JSON.parse(text); } catch { return { ok: [text] }; }
    if (!Array.isArray(parsed)) return { ok: [text] };
    return checkStringList(parsed);
  }
  return { error: "has no env override" };
}

// ---- the file ----

function readConfigFile(configFile, diagnostics) {
  const fileDiag = (key, message) =>
    diagnostics.push({ level: "error", key, file: configFile, message: `${configFile}: ${message}` });
  let raw;
  try {
    raw = readFileSync(configFile, "utf8");
  } catch (err) {
    fileDiag(null, `cannot be read (${err.code || err.message}); using env and defaults`);
    return null;
  }
  let doc;
  try {
    doc = JSON.parse(raw.replace(/^﻿/, ""));
  } catch (err) {
    fileDiag(null, `is not valid JSON (${err.message}); using env and defaults`);
    return null;
  }
  if (!isObject(doc)) {
    fileDiag(null, "must hold a JSON object; using env and defaults");
    return null;
  }
  if (doc.version !== 1) {
    const got = doc.version === undefined ? "missing" : JSON.stringify(doc.version);
    fileDiag("version", `"version" must be 1 (got ${got}); using env and defaults`);
    return null;
  }

  const found = new Map(); // key -> raw file value
  const visit = (sectionPath, obj) => {
    for (const [name, value] of Object.entries(obj)) {
      const key = `${sectionPath}.${name}`;
      if (!SECTIONS[sectionPath].includes(name)) {
        diagnostics.push({ level: "info", key, file: configFile, message: `${configFile}: unknown key "${key}" ignored` });
        continue;
      }
      if (SECTIONS[key]) {
        if (isObject(value)) visit(key, value);
        else fileDiag(key, `"${key}" must be an object; its keys use env and defaults`);
        continue;
      }
      found.set(key, value);
    }
  };
  for (const [name, value] of Object.entries(doc)) {
    if (name === "version" || name === "$schema") continue;
    if (TOP_LEVEL_KEYS.includes(name)) {
      found.set(name, value);
      continue;
    }
    if (!SECTIONS[name]) continue; // unknown top-level key (e.g. a later spec's): ignored silently
    if (isObject(value)) visit(name, value);
    else fileDiag(name, `"${name}" must be an object; its keys use env and defaults`);
  }
  return found;
}

// ---- resolution ----

/**
 * Resolve the effective config.
 * @param {{ projectDir?: string, env?: Record<string, string|undefined> }} [options]
 */
export function resolveConfig(options = {}) {
  const env = options.env || process.env;
  const sessionDir = resolve(options.projectDir || env.CLAUDE_PROJECT_DIR || process.cwd());
  const diagnostics = [];

  // AC-36: the file is read from the repository root only.
  const repoRoot = findRepoRoot(sessionDir) || sessionDir;
  const candidate = join(repoRoot, CONFIG_RELATIVE_PATH);
  const configFile = existsSync(candidate) ? candidate : null;
  const ignoredFiles = [];
  if (!samePath(repoRoot, sessionDir)) {
    const local = join(sessionDir, CONFIG_RELATIVE_PATH);
    if (existsSync(local)) {
      ignoredFiles.push(local);
      diagnostics.push({
        level: "warning",
        key: null,
        file: local,
        message:
          `${local} is ignored: the config is read from the repository root only ` +
          `(${candidate})`,
      });
    }
  }
  const projectRoot = configFile ? repoRoot : sessionDir;
  const fileValues = configFile ? readConfigFile(configFile, diagnostics) : null;

  const values = {};
  const source = {};
  const outsideProject = {};

  const pick = (spec, { useEnv = true, fallback = spec.default } = {}) => {
    if (useEnv && spec.env) {
      const raw = env[spec.env];
      if (typeof raw === "string" && raw.trim() !== "") {
        const parsed = parseEnvValue(spec, raw);
        if (parsed.ok !== undefined) return { value: parsed.ok, from: "env" };
        diagnostics.push({
          level: "error",
          key: spec.key,
          file: null,
          message: `${spec.env}=${JSON.stringify(raw)} ${parsed.error}; using the default for ${spec.key}`,
        });
        return { value: clone(fallback), from: "default" };
      }
    }
    if (fileValues && fileValues.has(spec.key)) {
      const checked = checkFileValue(spec, fileValues.get(spec.key));
      for (const problem of checked.problems || []) {
        diagnostics.push({ level: "error", key: spec.key, file: configFile, message: `${configFile}: "${spec.key}" ${problem}` });
      }
      if (checked.ok !== undefined) return { value: checked.ok, from: "file" };
      diagnostics.push({
        level: "error",
        key: spec.key,
        file: configFile,
        message: `${configFile}: "${spec.key}" ${checked.error}; using env and defaults for it`,
      });
    }
    return { value: clone(fallback), from: "default" };
  };

  const toAbsolute = (p) => (p === null ? null : isAbsolute(p) ? resolve(p) : resolve(projectRoot, p));
  const isOutside = (abs) => {
    if (abs === null) return false;
    const rel = relative(projectRoot, abs);
    return rel === ".." || rel.startsWith("../") || rel.startsWith("..\\") || isAbsolute(rel);
  };
  const setPath = (key, value, from) => {
    const abs = toAbsolute(value);
    values[key] = abs;
    source[key] = from;
    outsideProject[key] = isOutside(abs);
  };

  const spec = Object.fromEntries(KEYS.map((k) => [k.key, k]));
  for (const key of ["sdd.specDir", "sdd.planDir", "sdd.retroDir"]) {
    const { value, from } = pick(spec[key]);
    setPath(key, value, from);
  }
  {
    const { value, from } = pick(spec["sdd.telemetryLedger"]);
    if (value !== null) setPath("sdd.telemetryLedger", value, from);
    else {
      // Today's opt-in rule (AC-31, AC-37): the ledger exists only when retroDir does.
      const retro = values["sdd.retroDir"];
      let retroExists = false;
      try { retroExists = statSync(retro).isDirectory(); } catch { /* missing */ }
      setPath("sdd.telemetryLedger", retroExists ? join(retro, "ledger.jsonl") : null, "default");
    }
  }
  for (const key of [
    "sdd.worktrees.mode", "sdd.worktrees.setup", "review.gate", "review.baseBranch",
    "review.gatedCommands", "review.extraSkills", "review.routing", "review.waivers",
    "insights.nudge", "insights.target", "packs", "roles", "review.critical",
    "sdd.specFileName", "sdd.specIndex", "sdd.specApproval", "sdd.designReview", "agents",
  ]) {
    const { value, from } = pick(spec[key]);
    values[key] = value;
    source[key] = from;
  }
  {
    const target = values["insights.target"];
    const { value, from } = pick(spec["insights.path"], {
      useEnv: target === "learnings", // AC-30
      fallback: INSIGHTS_PATH_DEFAULTS[target],
    });
    if (target === "learnings") {
      // A per-module file name, not a project path: kept as written.
      values["insights.path"] = value;
      source["insights.path"] = from;
      outsideProject["insights.path"] = false;
    } else {
      setPath("insights.path", value, from);
      if (value === null) {
        diagnostics.push({
          level: "error",
          key: "insights.path",
          file: configFile,
          message:
            `${configFile || INSIGHTS_TARGET_ENV_NOTE}: "insights.path" is required when ` +
            `"insights.target" is "file"; nothing is written until it is set`,
        });
      }
    }
  }

  return {
    readerVersion: READER_VERSION,
    configFile,
    projectRoot,
    // Where the config file is read from, and so where a new one belongs: the nearest directory
    // with a `.git` entry, or the session directory when there is none. Unlike `projectRoot`
    // it does not depend on whether the file exists yet (SPEC-06 D-22).
    repoRoot,
    ignoredFiles,
    values,
    source,
    outsideProject,
    diagnostics,
  };
}

/**
 * Hook helper: one stderr line per error or warning. With `sections` (e.g. ["review"]),
 * key-specific diagnostics outside those sections are left out; problems with the
 * whole file and ignored files are always shown.
 */
export function writeDiagnostics(result, { stream = process.stderr, prefix = "engineering-config", sections } = {}) {
  for (const d of result.diagnostics) {
    if (d.level === "info") continue;
    const scoped = d.key && d.key !== "version";
    if (sections && scoped && !sections.some((s) => d.key === s || d.key.startsWith(`${s}.`))) continue;
    stream.write(`${prefix}: ${d.message}\n`);
  }
}

// ---- CLI ----

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return samePath(fileURLToPath(import.meta.url), process.argv[1]);
  } catch {
    return false;
  }
}

if (isMain()) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "resolve") {
    const i = rest.indexOf("--project");
    const projectDir = i >= 0 && rest[i + 1] ? rest[i + 1] : undefined;
    let result;
    try {
      result = resolveConfig({ projectDir });
    } catch (err) {
      result = { readerVersion: READER_VERSION, diagnostics: [{ level: "error", key: null, file: null, message: `reader failed: ${err.message}` }] };
    }
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } else {
    process.stderr.write("usage: node engineering-config.mjs resolve [--project <dir>]\n");
  }
  process.exitCode = 0;
}
