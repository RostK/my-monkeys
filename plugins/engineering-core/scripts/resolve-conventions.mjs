#!/usr/bin/env node
// resolve-conventions: merges the conventions layers into one effective configuration
// (SPEC-05 AC-10, AC-29). Normative reference: the engineering-core:roles skill.
//
// Layers, each replacing the same key of the one before:
//   1. core defaults (CORE_ROLES and CORE_CRITICAL below);
//   2. each active pack's registry file (skills/conventions/conventions.json), in the
//      project's `packs` order, or alphabetically by pack name when `packs` is unset;
//   3. the project file .claude/engineering.json (`roles`, `review.critical`,
//      `review.routing`), read through the SPEC-04 reader copy beside this script.
//
// The model never copies registry content: the orchestrating skill passes the PATH each
// pack's `conventions` skill states, and this script reads the file. It reads another
// plugin's file only at a path it was given and never searches plugin directories.
//
// Dependency-free (Node built-ins only). Registry files and the project file are data:
// they are parsed as JSON and nothing in them is executed.
//
// CLI:  node resolve-conventions.mjs [--project <dir>] [--pack <name>=<abs path>]...
//                                    [--file <repo-relative path>]...
//       Prints { packs, roles, unfilledRoles, notApplicableRoles, routing, critical, files?, diagnostics } as
//       JSON. The exit code is always 0: callers read `diagnostics`, not the exit code.
// Library: import { CORE_ROLES, CORE_CRITICAL, parseRegistry, mergeConventions,
//                   skillsForFile, rowMatches, globToRegExp } from "./resolve-conventions.mjs";

import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The role vocabulary (SPEC-05 AC-6). Adding a role is a core minor release. */
export const CORE_ROLES = Object.freeze([
  "language",
  "validation",
  "frontend-architecture",
  "frontend-framework",
  "ui-testing",
  "backend-architecture",
  "backend-framework",
  "data-access",
  "schema-design",
  "security-examples",
]);

/** The security criticals no project can disable (SPEC-03 D-7, SPEC-05 D-8). */
export const CORE_CRITICAL = Object.freeze([
  Object.freeze({
    id: "core.leaked-secret",
    rule: "A secret committed to the repository, written to a log, or otherwise exposed to someone who must not have it",
    roles: Object.freeze([]),
  }),
  Object.freeze({
    id: "core.missing-authz",
    rule: "An endpoint missing authorization, or open to injection / IDOR",
    roles: Object.freeze([]),
  }),
]);

/** What reviews a file that no routing row matches, besides the `language` fillers. */
export const CORE_SECURITY_SKILL = "engineering-core:security";

/**
 * Roles whose pack fillers add up instead of replacing each other (SPEC-05 AC-10, EC-1):
 * a full-stack repository needs both the frontend and the backend security examples. Pack
 * fillers are concatenated in pack order, without duplicates, and raise no `role-conflict`;
 * a project `roles` entry still replaces the whole list.
 */
export const ACCUMULATING_ROLES = Object.freeze(["security-examples"]);

const RULE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*$/;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v) => typeof v === "string" && v.trim() !== "";
const isTextList = (v) => Array.isArray(v) && v.every(isText);
const unique = (list) => [...new Set(list)];

// ---- one registry file ----

/**
 * Checks one parsed registry document. Returns `{ registry }` (normalised) or
 * `{ error }` naming the first problem; a registry with a problem is skipped whole (EC-7).
 */
export function parseRegistry(doc) {
  if (!isObject(doc)) return { error: "must hold a JSON object" };
  if (doc.format !== 1) return { error: `"format" must be 1 (got ${JSON.stringify(doc.format)})` };

  const roles = {};
  if (doc.roles !== undefined) {
    if (!isObject(doc.roles)) return { error: '"roles" must be an object of role name to an array of skill ids' };
    for (const [role, skills] of Object.entries(doc.roles)) {
      if (!isTextList(skills)) return { error: `"roles.${role}" must be an array of skill ids` };
      roles[role] = skills.map((s) => s.trim());
    }
  }

  const routing = [];
  if (doc.routing !== undefined) {
    if (!Array.isArray(doc.routing)) return { error: '"routing" must be an array of rows' };
    for (const [i, row] of doc.routing.entries()) {
      if (!isObject(row)) return { error: `"routing[${i}]" must be an object` };
      const match = isText(row.match) ? [row.match] : row.match;
      if (!isTextList(match) || match.length === 0) return { error: `"routing[${i}].match" must be a glob or a non-empty array of globs` };
      const skills = row.skills === undefined ? [] : row.skills;
      const rowRoles = row.roles === undefined ? [] : row.roles;
      if (!isTextList(skills)) return { error: `"routing[${i}].skills" must be an array of skill ids` };
      if (!isTextList(rowRoles)) return { error: `"routing[${i}].roles" must be an array of role names` };
      if (skills.length === 0 && rowRoles.length === 0) return { error: `"routing[${i}]" needs at least one entry in "skills" or "roles"` };
      const out = { match: match.map((s) => s.trim()), skills: skills.map((s) => s.trim()) };
      if (rowRoles.length > 0) out.roles = rowRoles.map((s) => s.trim());
      for (const key of ["bucket", "why"]) {
        if (row[key] === undefined) continue;
        if (!isText(row[key])) return { error: `"routing[${i}].${key}" must be a non-empty string` };
        out[key] = row[key].trim();
      }
      routing.push(out);
    }
  }

  const critical = [];
  if (doc.critical !== undefined) {
    if (!Array.isArray(doc.critical)) return { error: '"critical" must be an array of rows' };
    for (const [i, row] of doc.critical.entries()) {
      if (!isObject(row)) return { error: `"critical[${i}]" must be an object` };
      if (typeof row.id !== "string" || !RULE_ID.test(row.id)) return { error: `"critical[${i}].id" must be a rule id of the form <owner>.<kebab-name>` };
      if (row.id.startsWith("core.")) return { error: `"critical[${i}].id" (${row.id}): the "core." prefix is reserved for engineering-core` };
      if (!isText(row.rule)) return { error: `"critical[${i}].rule" must be a non-empty string` };
      if (row.roles !== undefined && !isTextList(row.roles)) return { error: `"critical[${i}].roles" must be an array of role names` };
      critical.push({ id: row.id, rule: row.rule.trim(), roles: (row.roles || []).map((s) => s.trim()) });
    }
  }

  return { registry: { roles, routing, critical } };
}

// ---- the merge ----

/**
 * Pure merge of the three layers (AC-10).
 * @param {object} input
 * @param {Array<{name: string, registry?: object, error?: string, missing?: string}>} input.packs
 *   The packs the caller found, in any order. `registry` is a parseRegistry() result;
 *   `missing` is the path that could not be read; `error` is a parse problem.
 * @param {{ packs?: string[]|null, roles?: object, critical?: object[], routing?: object[] }} [input.project]
 *   The project file's values: `packs`, `roles`, `review.critical`, `review.routing`.
 */
export function mergeConventions({ packs = [], project = {} } = {}) {
  const diagnostics = [];
  const diag = (level, code, message, extra = {}) => diagnostics.push({ level, code, message, ...extra });

  // Which packs are active, and in which order (AC-12, AC-13).
  const given = new Map();
  for (const pack of packs) {
    if (given.has(pack.name)) diag("warning", "pack-duplicate", `pack \`${pack.name}\` was passed twice; the first is used`, { pack: pack.name });
    else given.set(pack.name, pack);
  }
  const listed = Array.isArray(project.packs) ? unique(project.packs) : null;
  let order;
  if (listed) {
    order = [];
    for (const name of listed) {
      if (given.has(name)) order.push(name);
      else diag("warning", "pack-not-installed", `pack \`${name}\` listed but not installed`, { pack: name });
    }
    for (const name of given.keys()) {
      if (!listed.includes(name)) {
        diag("info", "pack-not-listed", `pack \`${name}\` is installed but not listed in \`packs\`; it is not active`, { pack: name });
      }
    }
  } else {
    order = [...given.keys()].sort();
  }

  const roles = Object.fromEntries(CORE_ROLES.map((role) => [role, { skills: [], source: "core" }]));
  const routing = [];
  const critical = CORE_CRITICAL.map((row) => ({ id: row.id, rule: row.rule, roles: [...row.roles], source: "core" }));
  const active = [];

  for (const name of order) {
    const pack = given.get(name);
    if (pack.missing) {
      diag("warning", "pack-file-missing", `pack \`${name}\`: registry file not found or unreadable at ${pack.missing}; the pack is skipped`, { pack: name });
      continue;
    }
    if (pack.error || !pack.registry) {
      diag("error", "pack-malformed", `pack \`${name}\`: registry file is malformed (${pack.error || "no content"}); the pack is skipped`, { pack: name });
      continue;
    }
    active.push(name);
    for (const [role, skills] of Object.entries(pack.registry.roles)) {
      if (!CORE_ROLES.includes(role)) {
        diag("warning", "unknown-role", `unknown role \`${role}\` from \`${name}\`; ignored`, { pack: name, role });
        continue;
      }
      const before = roles[role];
      if (ACCUMULATING_ROLES.includes(role) && before.source !== "core") {
        roles[role] = { skills: unique([...before.skills, ...skills]), source: `${before.source}, ${name}` };
        continue;
      }
      if (before.source !== "core") {
        diag("warning", "role-conflict",
          `role \`${role}\` is filled by both \`${before.source}\` and \`${name}\`; \`${name}\` wins because it comes later` +
            (listed ? " in `packs`" : " alphabetically (set `packs` to choose the order)"),
          { pack: name, role });
      }
      roles[role] = { skills: [...skills], source: name };
    }
    for (const row of pack.registry.routing) {
      for (const role of row.roles || []) {
        if (!CORE_ROLES.includes(role)) diag("warning", "unknown-role", "unknown role '" + role + "' on a routing row from '" + name + "'; ignored", { pack: name, role });
      }
      routing.push({ ...row, mode: "add", source: name });
    }
    for (const row of pack.registry.critical) {
      for (const role of row.roles) {
        if (!CORE_ROLES.includes(role)) diag("warning", "unknown-role", `unknown role \`${role}\` on critical rule \`${row.id}\` from \`${name}\``, { pack: name, role });
      }
      const at = critical.findIndex((c) => c.id === row.id);
      if (at !== -1) {
        diag("warning", "rule-conflict", `critical rule \`${row.id}\` is declared by both \`${critical[at].source}\` and \`${name}\`; \`${name}\`'s wording is used`, { pack: name, rule: row.id });
        critical[at] = { ...row, source: name };
      } else critical.push({ ...row, source: name });
    }
  }

  // Layer 3: the project file.
  for (const [role, skills] of Object.entries(project.roles || {})) {
    if (!CORE_ROLES.includes(role)) {
      diag("warning", "unknown-role", `unknown role \`${role}\` from \`.claude/engineering.json\`; ignored`, { role });
      continue;
    }
    // An empty list in the project file says the role does not apply to this repository.
    roles[role] = skills.length === 0 ? { skills: [], source: "project", notApplicable: true } : { skills: [...skills], source: "project" };
  }
  for (const row of project.routing || []) {
    routing.push({ match: [...row.match], skills: [...row.skills], mode: row.mode || "add", source: "project" });
  }
  for (const row of project.critical || []) {
    if (row.disable !== undefined) {
      if (row.disable.startsWith("core.")) {
        diag("warning", "core-rule-disable",
          `\`review.critical\` tries to disable \`${row.disable}\`: a core rule cannot be disabled, the row is ignored (use \`review.waivers\` for an exception in particular files)`,
          { rule: row.disable });
        continue;
      }
      const at = critical.findIndex((c) => c.id === row.disable);
      if (at === -1) diag("info", "unknown-disable", `\`review.critical\` disables \`${row.disable}\`, which no active layer declares`, { rule: row.disable });
      else critical.splice(at, 1);
      continue;
    }
    if (row.id.startsWith("core.")) {
      diag("warning", "core-rule-redefine", `\`review.critical\` row \`${row.id}\` uses the reserved "core." prefix; ignored`, { rule: row.id });
      continue;
    }
    for (const role of row.roles || []) {
      if (!CORE_ROLES.includes(role)) diag("warning", "unknown-role", `unknown role \`${role}\` on critical rule \`${row.id}\` from \`.claude/engineering.json\``, { role });
    }
    const at = critical.findIndex((c) => c.id === row.id);
    const next = { id: row.id, rule: row.rule, roles: [...(row.roles || [])], source: "project" };
    if (at !== -1) critical[at] = next;
    else critical.push(next);
  }

  // A pack row may name roles beside its own skills ("these files also go to whatever fills
  // `language`"). They are turned into skill ids here, once every layer has had its say.
  for (const row of routing) {
    if (!row.roles) continue;
    const fromRoles = row.roles.filter((role) => CORE_ROLES.includes(role)).flatMap((role) => roles[role].skills);
    row.skills = unique([...row.skills, ...fromRoles]);
  }

  // Unfilled: no skill, and nobody said why (report it). Not applicable: the project emptied it (stay quiet).
  const notApplicableRoles = CORE_ROLES.filter((role) => roles[role].notApplicable === true);
  const unfilledRoles = CORE_ROLES.filter((role) => roles[role].skills.length === 0 && !roles[role].notApplicable);
  return { packs: active, roles, unfilledRoles, notApplicableRoles, routing, critical, diagnostics };
}

// ---- routing one file ----

/**
 * A glob as a RegExp over a repository-relative, `/`-separated path. `*` and `?` stay
 * inside one segment, `**` spans segments, `{a,b}` is alternation, and a pattern with no
 * `/` matches a file name at any depth.
 */
export function globToRegExp(glob) {
  let pattern = String(glob).trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!pattern.includes("/")) pattern = `**/${pattern}`;
  let source = "";
  let braces = 0;
  for (let i = 0; i < pattern.length; i += 1) {
    const rest = pattern.slice(i);
    const ch = pattern[i];
    if (rest === "/**") { source += "(?:/.*)?"; break; }
    if (rest.startsWith("**/")) { source += "(?:.*/)?"; i += 2; }
    else if (rest.startsWith("**")) { source += ".*"; i += 1; }
    else if (ch === "*") source += "[^/]*";
    else if (ch === "?") source += "[^/]";
    else if (ch === "{") { source += "(?:"; braces += 1; }
    else if (ch === "}" && braces > 0) { source += ")"; braces -= 1; }
    else if (ch === "," && braces > 0) source += "|";
    else source += ch.replace(/[.+^$()|[\]\\{}]/g, "\\$&");
  }
  if (braces > 0) source += ")".repeat(braces);
  return new RegExp(`^${source}$`);
}

const CONFIG_FILE = ".claude/engineering.json";

// Whether one routing row matches a path. A pack row describes a stack's source layout (a
// "hooks" or "components" folder at any depth), and a dot-directory is tooling, not that
// layout: .claude/hooks/ holds Claude Code hook scripts, not React hooks. So a pack row's glob
// matches a path under a dot-directory only when the glob names that directory itself (a
// ".storybook" segment). A project row is the project's own statement and matches as written.
export function rowMatches(row, path) {
  const hidden = row.source === "project" ? [] : path.split("/").slice(0, -1).filter((dir) => dir.startsWith("."));
  return row.match.some((glob) => {
    if (hidden.length > 0) {
      const named = String(glob).replace(/\\/g, "/").split("/");
      if (!hidden.every((dir) => named.includes(dir))) return false;
    }
    return globToRegExp(glob).test(path);
  });
}

/**
 * The review skills for one changed file (AC-10 routing, SPEC-04 AC-25).
 * Pack rows and project `add` rows add up. A matching project `replace` row leaves only
 * the `replace` rows' skills; with none, the file is skipped. A file no pack row matches gets
 * the `language` fillers and the core security skill (AC-7), and a project `add` row adds to
 * those: only a `replace` row takes them away. `unmatched` is true when no row at all matches.
 * `extraSkills` join every reviewed file. The project config file is never skipped. A pack row does not reach into a
 * dot-directory its glob does not name (see rowMatches).
 */
export function skillsForFile(effective, file, extraSkills = []) {
  const path = String(file).replace(/\\/g, "/").replace(/^\.\//, "");
  // A pack row whose roles are all unfilled and that has no skills of its own reviews nothing.
  const matched = effective.routing.filter(
    (row) => (row.skills.length > 0 || row.mode === "replace") && rowMatches(row, path),
  );
  const replace = matched.filter((row) => row.mode === "replace");
  const sources = unique(matched.map((row) => row.source));
  if (replace.length > 0) {
    const skills = unique(replace.flatMap((row) => row.skills));
    if (skills.length === 0 && path !== CONFIG_FILE) return { skills: [], skipped: true, unmatched: false, sources };
    return { skills: unique([...skills, ...extraSkills]), skipped: false, unmatched: false, sources };
  }
  if (matched.every((row) => row.source === "project")) {
    const skills = [...effective.roles.language.skills, CORE_SECURITY_SKILL, ...matched.flatMap((row) => row.skills), ...extraSkills];
    return { skills: unique(skills), skipped: false, unmatched: matched.length === 0, sources };
  }
  return { skills: unique([...matched.flatMap((row) => row.skills), ...extraSkills]), skipped: false, unmatched: false, sources };
}

// ---- CLI ----

/** Reads and parses one registry file. Never throws. */
export function loadPack(name, path) {
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return { name, missing: path };
  }
  let doc;
  try {
    doc = JSON.parse(raw.replace(/^﻿/, ""));
  } catch (err) {
    return { name, error: `not valid JSON: ${err.message}` };
  }
  const parsed = parseRegistry(doc);
  return parsed.error ? { name, error: parsed.error } : { name, registry: parsed.registry };
}

export function parseArgs(argv) {
  const out = { packs: [], files: [], project: undefined, problems: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg === "--pack") {
      const at = (value || "").indexOf("=");
      if (at <= 0 || at === value.length - 1) out.problems.push(`--pack needs <name>=<path> (got ${JSON.stringify(value ?? "")})`);
      else out.packs.push({ name: value.slice(0, at).trim(), path: value.slice(at + 1).trim() });
      i += 1;
    } else if (arg === "--file") {
      if (value) out.files.push(value);
      i += 1;
    } else if (arg === "--project") {
      out.project = value;
      i += 1;
    } else out.problems.push(`unknown argument ${JSON.stringify(arg)}`);
  }
  return out;
}

async function run(argv) {
  const args = parseArgs(argv);
  const diagnostics = args.problems.map((message) => ({ level: "error", code: "usage", message }));

  let config = { values: {}, diagnostics: [] };
  try {
    const reader = await import(new URL("./engineering-config.mjs", import.meta.url).href);
    config = reader.resolveConfig({ projectDir: args.project });
  } catch (err) {
    diagnostics.push({ level: "error", code: "config-reader", message: `the project config reader failed (${err.message}); the project layer is empty` });
  }
  for (const d of config.diagnostics || []) {
    if (d.level !== "info") diagnostics.push({ level: d.level, code: "config", message: d.message });
  }
  const values = config.values || {};

  const merged = mergeConventions({
    packs: args.packs.map((p) => loadPack(p.name, resolve(p.path))),
    project: {
      packs: values.packs ?? null,
      roles: values.roles || {},
      critical: values["review.critical"] || [],
      routing: values["review.routing"] || [],
    },
  });

  const result = {
    configFile: config.configFile ?? null,
    packsSetBy: Array.isArray(values.packs) ? "project" : "discovery",
    packs: merged.packs,
    roles: merged.roles,
    unfilledRoles: merged.unfilledRoles,
    notApplicableRoles: merged.notApplicableRoles,
    routing: merged.routing,
    critical: merged.critical,
  };
  if (args.files.length > 0) {
    const extra = values["review.extraSkills"] || [];
    result.files = Object.fromEntries(args.files.map((f) => [f.replace(/\\/g, "/"), skillsForFile(merged, f, extra)]));
  }
  result.diagnostics = [...diagnostics, ...merged.diagnostics];
  return result;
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
  let result;
  try {
    result = await run(process.argv.slice(2));
  } catch (err) {
    result = { diagnostics: [{ level: "error", code: "resolver", message: `resolve-conventions failed: ${err.message}` }] };
  }
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  process.exitCode = 0;
}
