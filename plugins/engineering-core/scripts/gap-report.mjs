#!/usr/bin/env node
// gap-report: which technologies the project uses that no active skill covers, which packs to
// recommend, and which `targets` the lockfile no longer admits (SPEC-06 AC-16, AC-17, AC-19,
// AC-36, AC-37, AC-38; PLAN-06 PD-7, PD-8). engineering-core:setup prints this output; it
// never classifies a dependency itself.
//
// Dependency-free (Node built-ins only). Every input is data: parsed as JSON, never executed.
// No network, no writes.
//
// CLI:  node gap-report.mjs [--project <dir>] [--facts <file>] [--pack <name>=<registry path>]...
//   --project  the session directory; the project root is the config reader's `projectRoot`
//              (SPEC-04 AC-36, via ./engineering-config.mjs).
//   --facts    a repo-facts JSON file. Without it, ./repo-facts.mjs is imported and
//              collectFacts(projectRoot, { extraPatterns }) runs, where extraPatterns are the
//              passed packs' `detect.files`, their inline `covers` files and the known packs'
//              `detect.files`.
//   --pack     the same arguments as resolve-conventions.mjs: one per installed pack, with the
//              path its `conventions` skill states. Which packs are active is the resolver's
//              rule (mergeConventions with the project's `packs`), not re-derived here.
//   Prints the report as JSON. The exit code is always 0: callers read `diagnostics`.
//
// Files read under the project root:
//   .claude/skills/<name>/provenance.json   every one found (adopted / drafted skill records);
//                                           `targets` ({ dep: [majors] }) is what this reads.
//   .claude/engineering/accepted-gaps.json  accepted gaps, written by engineering-core:setup
//                                           only on the user's confirmation (AC-38):
//                                           { "accepted": [ { "id": "<technology id>",
//                                                             "reason": "<non-empty text>",
//                                                             "acceptedAt": "<ISO 8601 date>" } ] }
//                                           An entry with no id or no reason is skipped with a
//                                           diagnostic.
//
// Output (all arrays sorted by technology id, unless stated):
//   detected            [ { id, name, category, source, evidence: { dependencies: [names], files: [paths] } } ]
//                       source: "catalogue" or "pack:<name>" (an inline `covers` entry).
//   covered             [ { id, name, by: [ { kind: "pack"|"skill", name } ] } ]
//   gaps                [ { id, name, evidence: { dependencies: [names],
//                                                 files: [ { path, reviewedBy: [skill ids], fallback } ] } } ]
//                       reviewedBy is resolve-conventions' skillsForFile(...).skills for that
//                       path (review.extraSkills included); fallback is true when no routing row
//                       matched it (the `language` fillers + engineering-core:security, SPEC-05 AC-7).
//   accepted            [ { id, name, reason, acceptedAt } ]  detected, not covered, accepted.
//   removableAccepted   [ { id, reason, acceptedAt, why: "not-detected"|"covered" } ]
//   unclassifiedCount   number of distinct declared dependency names that match no catalogue
//                       entry (inline entries included); names declared only with a
//                       workspace:/link:/file:/portal: range (the project's own packages) are not counted.
//   routedWithoutProvenance  [ skill names ] project skills (ids without "<plugin>:") named in
//                       review.extraSkills or a review.routing row that have no provenance record.
//   targetMismatches    [ { owner: { kind: "pack"|"skill", name }, dependency, targets: [majors],
//                           resolved, resolvedMajor } ]  a declared dependency whose resolved
//                       version's major is not in the owner's targets; no resolved version → skipped.
//   packsWithoutCovers  [ pack names ] active packs whose registry declares no `covers` (D-19).
//   recommendedPacks    [ { name, installed, description?, matched: { dependencies, files } } ]
//                       packs whose `detect` matches: the passed packs (installed: true) and the
//                       other entries of ../data/known-packs.json (installed: false); installed
//                       first, then by name (AC-18).
//   activePacks         [ pack names ] in the order the resolver applies them.
//   diagnostics         [ { level, code, message, from } ], from: "gap-report"|"resolver"|"config".
//
// Library: import { buildGapReport, loadPackExtended, technologyFilesMatch } from "./gap-report.mjs";
//   buildGapReport({
//     facts,          // repo-facts output (factsVersion 1): manifests[].dependencies[{ name, resolved }],
//                     //   configFiles[{ path, pattern }]
//     catalogue,      // { technologies: [ { id, name, category, dependencies, files } ] }
//     packs,          // [ loadPackExtended(name, path) ]: a loadPack() result plus the registry's
//                     //   raw `detect`, `covers`, `targets` (undefined when absent)
//     knownPacks,     // { packs: [ { name, description, detect, covers } ] } or null
//     config,         // the config reader's `values` (packs, roles, review.critical,
//                     //   review.routing, review.extraSkills)
//     provenance,     // { "<skill name>": <provenance record> }, one per .claude/skills/<name>/provenance.json
//     acceptedGaps,   // the parsed accepted-gaps.json, or null when absent
//     diagnostics,    // optional: rows to prepend (CLI read problems)
//   }) -> the output above

import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { globToRegExp, loadPack, mergeConventions, parseArgs, skillsForFile } from "./resolve-conventions.mjs";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v) => typeof v === "string" && v.trim() !== "";
const textList = (v) => (Array.isArray(v) ? v.filter(isText).map((s) => s.trim()) : []);
const unique = (list) => [...new Set(list)];
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const ACCEPTED_GAPS_PATH = ".claude/engineering/accepted-gaps.json";
export const PROJECT_SKILLS_DIR = ".claude/skills";

// ---- matching ----

/**
 * True when a catalogue / detect `files` pattern matches one collected config file.
 * Patterns are relative to a manifest directory or the project root, so the pattern is tried
 * against every trailing run of the path's segments. A directory ends with "/" on both sides.
 */
export function technologyFilesMatch(pattern, configFile) {
  if (!isText(pattern) || !configFile) return false;
  if (configFile.pattern === pattern) return true;
  const path = String(configFile.path || "").replace(/\\/g, "/").replace(/^\.\//, "");
  if (!path) return false;
  const isDir = path.endsWith("/");
  const segments = path.replace(/\/$/, "").split("/");
  const re = globToRegExp(pattern.trim());
  for (let i = 0; i < segments.length; i += 1) {
    const suffix = segments.slice(i).join("/") + (isDir ? "/" : "");
    if (re.test(suffix)) return true;
  }
  return false;
}

/** Declared dependencies over every manifest (EC-1 union; EC-2: lockfile-only entries never count). */
function declaredDependencies(facts) {
  const out = new Map(); // name -> [resolved versions]
  for (const manifest of Array.isArray(facts?.manifests) ? facts.manifests : []) {
    if (!Array.isArray(manifest?.dependencies)) continue;
    for (const dep of manifest.dependencies) {
      if (!isText(dep?.name)) continue;
      const list = out.get(dep.name) ?? [];
      if (isText(dep.resolved)) list.push(dep.resolved.trim());
      out.set(dep.name, list);
    }
  }
  return out;
}

/** A range that points inside the repository (a workspace package or a local path), not at a registry. */
const INTERNAL_RANGE = /^\s*(workspace|link|file|portal):/;

/**
 * Declared names whose every declaration is workspace-internal (`workspace:`, `link:`, `file:`,
 * `portal:`). They are the project's own packages, so they are not counted as unclassified.
 * They stay technology evidence: a catalogue dependency linked locally is still that technology.
 */
function internalDependencies(facts) {
  const external = new Set();
  const internal = new Set();
  for (const manifest of Array.isArray(facts?.manifests) ? facts.manifests : []) {
    if (!Array.isArray(manifest?.dependencies)) continue;
    for (const dep of manifest.dependencies) {
      if (!isText(dep?.name)) continue;
      if (typeof dep.range === "string" && INTERNAL_RANGE.test(dep.range)) internal.add(dep.name);
      else external.add(dep.name);
    }
  }
  return new Set([...internal].filter((name) => !external.has(name)));
}

function matchSpec(spec, declared, configFiles) {
  const dependencies = textList(spec?.dependencies).filter((d) => declared.has(d)).sort();
  const files = unique(
    configFiles.filter((cf) => textList(spec?.files).some((p) => technologyFilesMatch(p, cf))).map((cf) => cf.path),
  ).sort();
  return { dependencies, files };
}

const majorOf = (version) => {
  const m = /^\s*[v=^~]*(\d+)/.exec(String(version));
  return m ? Number(m[1]) : null;
};

// ---- registry extras ----

/** loadPack() plus the registry fields parseRegistry drops: detect, covers, targets. Never throws. */
export function loadPackExtended(name, path) {
  const pack = loadPack(name, path);
  if (pack.missing || pack.error) return pack;
  try {
    const doc = JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
    return { ...pack, detect: doc.detect, covers: doc.covers, targets: doc.targets };
  } catch {
    return pack;
  }
}

function normaliseTargets(targets, owner, diag) {
  if (targets === undefined || targets === null) return {};
  if (!isObject(targets)) {
    diag("warning", "targets-malformed", `${owner}: "targets" must be an object of dependency name to an array of major versions; ignored`);
    return {};
  }
  const out = {};
  for (const [dep, majors] of Object.entries(targets)) {
    if (!Array.isArray(majors) || majors.length === 0 || !majors.every((m) => Number.isInteger(m) && m >= 0)) {
      diag("warning", "targets-malformed", `${owner}: "targets.${dep}" must be a non-empty array of integer majors; ignored`);
      continue;
    }
    out[dep] = [...majors];
  }
  return out;
}

const skillName = (id) => (isText(id) && !id.includes(":") ? id.trim() : null);

// ---- the report ----

export function buildGapReport({
  facts,
  catalogue,
  packs = [],
  knownPacks = null,
  config = {},
  provenance = {},
  acceptedGaps = null,
  diagnostics: initial = [],
} = {}) {
  const diagnostics = [...initial];
  const diag = (level, code, message, extra = {}) => diagnostics.push({ level, code, message, from: "gap-report", ...extra });

  // Active packs: the resolver's rule, from the resolver's own code.
  const merged = mergeConventions({
    packs,
    project: {
      packs: config.packs ?? null,
      roles: config.roles || {},
      critical: config["review.critical"] || [],
      routing: config["review.routing"] || [],
    },
  });
  for (const d of merged.diagnostics) diagnostics.push({ ...d, from: "resolver" });
  // First wins on a duplicated name, as in mergeConventions (which reports `pack-duplicate`).
  const packByName = new Map();
  for (const p of packs) if (!packByName.has(p.name)) packByName.set(p.name, p);
  const active = merged.packs.map((name) => packByName.get(name));

  // The catalogue for this run: core's entries plus active packs' inline `covers` entries.
  const technologies = new Map();
  for (const t of Array.isArray(catalogue?.technologies) ? catalogue.technologies : []) {
    if (!isText(t?.id)) continue;
    technologies.set(t.id, { id: t.id, name: t.name, category: t.category ?? null, dependencies: textList(t.dependencies), files: textList(t.files), source: "catalogue" });
  }
  const coveredBy = new Map(); // id -> [{ kind, name }]
  const addCover = (id, by) => {
    const list = coveredBy.get(id) ?? [];
    if (!list.some((b) => b.kind === by.kind && b.name === by.name)) list.push(by);
    coveredBy.set(id, list);
  };
  const packsWithoutCovers = [];
  const pendingIds = []; // ids checked once every active pack's inline entries are known
  for (const pack of active) {
    if (pack.covers === undefined || pack.covers === null) {
      packsWithoutCovers.push(pack.name);
      continue;
    }
    if (!Array.isArray(pack.covers)) {
      diag("warning", "covers-malformed", `pack \`${pack.name}\`: "covers" must be an array; ignored`, { pack: pack.name });
      packsWithoutCovers.push(pack.name);
      continue;
    }
    for (const entry of pack.covers) {
      if (isObject(entry) && isText(entry.id)) {
        if (technologies.has(entry.id)) {
          if (technologies.get(entry.id).source !== "catalogue") {
            diag("info", "covers-inline-duplicate", `pack \`${pack.name}\`: inline \`covers\` entry \`${entry.id}\` is also declared by ${technologies.get(entry.id).source}; the first is used`, { pack: pack.name, technology: entry.id });
          } else {
            diag("info", "covers-inline-shadowed", `pack \`${pack.name}\`: inline \`covers\` entry \`${entry.id}\` has a catalogue id; the catalogue entry is used`, { pack: pack.name, technology: entry.id });
          }
        } else {
          technologies.set(entry.id, {
            id: entry.id,
            name: isText(entry.name) ? entry.name : entry.id,
            category: entry.category ?? null,
            dependencies: textList(entry.dependencies),
            files: textList(entry.files),
            source: `pack:${pack.name}`,
          });
        }
        addCover(entry.id, { kind: "pack", name: pack.name });
      } else if (isText(entry)) {
        if (technologies.has(entry)) addCover(entry, { kind: "pack", name: pack.name });
        else pendingIds.push({ id: entry, pack: pack.name });
      } else {
        diag("warning", "covers-malformed", `pack \`${pack.name}\`: a "covers" entry must be a technology id or an inline entry; ignored`, { pack: pack.name });
      }
    }
  }
  // Ids that only an inline entry of a later pack defines are resolved after every pack is read.
  for (const { id, pack } of pendingIds) {
    if (technologies.has(id)) addCover(id, { kind: "pack", name: pack });
    else diag("warning", "unknown-covers-id", `pack \`${pack}\`: \`covers\` names \`${id}\`, which is neither in the technology catalogue nor an inline entry; ignored`, { pack, technology: id });
  }

  // Detection (AC-19): declared dependencies and collected config files.
  const declared = declaredDependencies(facts);
  const configFiles = (Array.isArray(facts?.configFiles) ? facts.configFiles : []).filter((cf) => isText(cf?.path));
  const detected = [];
  for (const tech of technologies.values()) {
    const evidence = matchSpec(tech, declared, configFiles);
    if (evidence.dependencies.length === 0 && evidence.files.length === 0) continue;
    detected.push({ id: tech.id, name: tech.name, category: tech.category, source: tech.source, evidence });
  }
  detected.sort(byId);
  const classified = new Set([...technologies.values()].flatMap((t) => t.dependencies));
  const internal = internalDependencies(facts);
  const unclassifiedCount = [...declared.keys()].filter((d) => !classified.has(d) && !internal.has(d)).length;

  // Project skills: review.extraSkills and review.routing rows.
  const extraSkills = textList(config["review.extraSkills"]);
  const routedIds = unique([...extraSkills, ...(config["review.routing"] || []).flatMap((row) => textList(row?.skills))]);
  const projectSkills = unique(routedIds.map(skillName).filter(Boolean));
  const records = isObject(provenance) ? provenance : {};
  const routedWithoutProvenance = projectSkills.filter((name) => !isObject(records[name])).sort();
  const skillTargets = new Map();
  for (const [name, record] of Object.entries(records)) {
    if (!isObject(record)) continue;
    skillTargets.set(name, normaliseTargets(record.targets, `skill \`${name}\` provenance`, diag));
  }
  for (const name of projectSkills) {
    const targets = skillTargets.get(name);
    if (!targets) continue;
    for (const tech of technologies.values()) {
      if (tech.dependencies.some((d) => Object.hasOwn(targets, d))) addCover(tech.id, { kind: "skill", name });
    }
  }

  // Accepted gaps (AC-38).
  const acceptedById = new Map();
  if (acceptedGaps !== null && acceptedGaps !== undefined) {
    if (!isObject(acceptedGaps) || !Array.isArray(acceptedGaps.accepted)) {
      diag("warning", "accepted-gaps-malformed", `${ACCEPTED_GAPS_PATH} must hold { "accepted": [ { id, reason, acceptedAt } ] }; ignored`);
    } else {
      for (const [i, row] of acceptedGaps.accepted.entries()) {
        if (!isObject(row) || !isText(row.id) || !isText(row.reason)) {
          diag("warning", "accepted-gap-malformed", `${ACCEPTED_GAPS_PATH}: entry ${i} needs an "id" and a non-empty "reason"; ignored`);
          continue;
        }
        if (!acceptedById.has(row.id)) acceptedById.set(row.id, { id: row.id, reason: row.reason.trim(), acceptedAt: isText(row.acceptedAt) ? row.acceptedAt : null });
      }
    }
  }

  // Classification.
  const effective = merged;
  const covered = [];
  const gaps = [];
  const accepted = [];
  const detectedIds = new Set(detected.map((t) => t.id));
  for (const tech of detected) {
    const by = coveredBy.get(tech.id);
    if (by && by.length > 0) {
      covered.push({ id: tech.id, name: tech.name, by: [...by].sort((a, b) => (a.kind + a.name < b.kind + b.name ? -1 : 1)) });
      continue;
    }
    const acc = acceptedById.get(tech.id);
    if (acc) {
      accepted.push({ id: tech.id, name: tech.name, reason: acc.reason, acceptedAt: acc.acceptedAt });
      continue;
    }
    gaps.push({
      id: tech.id,
      name: tech.name,
      evidence: {
        dependencies: tech.evidence.dependencies,
        files: tech.evidence.files.map((path) => {
          const routed = skillsForFile(effective, path, extraSkills);
          return { path, reviewedBy: routed.skills, fallback: routed.unmatched };
        }),
      },
    });
  }
  const removableAccepted = [];
  for (const acc of acceptedById.values()) {
    if (!detectedIds.has(acc.id)) removableAccepted.push({ ...acc, why: "not-detected" });
    else if (coveredBy.get(acc.id)?.length) removableAccepted.push({ ...acc, why: "covered" });
  }
  removableAccepted.sort(byId);

  // Targets (AC-37, PD-8): is the resolved major in the list. No range parsing.
  const targetMismatches = [];
  const checkTargets = (owner, targets) => {
    for (const [dependency, majors] of Object.entries(targets)) {
      for (const resolved of unique(declared.get(dependency) ?? [])) {
        const resolvedMajor = majorOf(resolved);
        if (resolvedMajor === null || majors.includes(resolvedMajor)) continue;
        targetMismatches.push({ owner, dependency, targets: [...majors], resolved, resolvedMajor });
      }
    }
  };
  for (const pack of active) checkTargets({ kind: "pack", name: pack.name }, normaliseTargets(pack.targets, `pack \`${pack.name}\``, diag));
  for (const [name, targets] of [...skillTargets].sort(([a], [b]) => (a < b ? -1 : 1))) checkTargets({ kind: "skill", name }, targets);

  // Pack recommendations (AC-18, EC-3: every matching pack is listed).
  const recommendedPacks = [];
  const passed = new Set(packs.map((p) => p.name));
  const recommend = (name, installed, detect, description) => {
    if (!isObject(detect)) return;
    const matched = matchSpec(detect, declared, configFiles);
    if (matched.dependencies.length === 0 && matched.files.length === 0) return;
    const row = { name, installed };
    if (isText(description)) row.description = description;
    row.matched = matched;
    recommendedPacks.push(row);
  };
  for (const pack of packByName.values()) {
    if (!pack.missing && !pack.error) recommend(pack.name, true, pack.detect);
  }
  for (const known of Array.isArray(knownPacks?.packs) ? knownPacks.packs : []) {
    if (isText(known?.name) && !passed.has(known.name)) recommend(known.name, false, known.detect, known.description);
  }
  recommendedPacks.sort((a, b) => (a.installed !== b.installed ? (a.installed ? -1 : 1) : a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  return {
    detected,
    covered,
    gaps,
    accepted,
    removableAccepted,
    unclassifiedCount,
    routedWithoutProvenance,
    targetMismatches,
    packsWithoutCovers,
    recommendedPacks,
    activePacks: [...merged.packs],
    diagnostics,
  };
}

// ---- CLI ----

function readJson(path, diag, code, { optional = false } = {}) {
  if (!existsSync(path)) {
    if (!optional) diag("error", code, `${path} not found`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
  } catch (err) {
    diag(optional ? "warning" : "error", code, `${path} could not be read as JSON (${err.message})`);
    return null;
  }
}

function readProvenance(projectRoot, diag) {
  const out = {};
  const dir = join(projectRoot, PROJECT_SKILLS_DIR);
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    // A symlinked or junctioned skill directory is not a Dirent directory; provenance.json decides.
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const file = join(dir, entry.name, "provenance.json");
    if (!existsSync(file)) continue;
    const record = readJson(file, diag, "provenance-unreadable", { optional: true });
    if (isObject(record)) out[entry.name] = record;
  }
  return out;
}

async function run(argv) {
  const diagnostics = [];
  const diag = (level, code, message) => diagnostics.push({ level, code, message, from: "gap-report" });

  let factsPath;
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--facts") {
      factsPath = argv[i + 1];
      i += 1;
    } else rest.push(argv[i]);
  }
  const args = parseArgs(rest);
  for (const message of args.problems) diag("error", "usage", message);
  if (args.files.length > 0) diag("error", "usage", "--file is a resolve-conventions.mjs argument; gap-report.mjs ignores it");
  if (factsPath === undefined && argv.includes("--facts")) diag("error", "usage", "--facts needs a file path");

  let config = { values: {}, diagnostics: [], projectRoot: resolve(args.project || process.cwd()) };
  try {
    const reader = await import(new URL("./engineering-config.mjs", import.meta.url).href);
    config = reader.resolveConfig({ projectDir: args.project });
  } catch (err) {
    diag("error", "config-reader", `the project config reader failed (${err.message}); the project layer is empty`);
  }
  for (const d of config.diagnostics || []) {
    if (d.level !== "info") diagnostics.push({ level: d.level, code: "config", message: d.message, from: "config" });
  }
  // repoRoot: where the config file is read from, also before it exists (SPEC-06 D-22).
  const projectRoot = config.repoRoot || config.projectRoot || resolve(args.project || process.cwd());

  const here = (p) => fileURLToPath(new URL(p, import.meta.url));
  const catalogue = readJson(here("../data/known-technologies.json"), diag, "catalogue-unreadable") || { technologies: [] };
  const knownPacks = readJson(here("../data/known-packs.json"), diag, "known-packs-unreadable") || { packs: [] };
  const packs = args.packs.map((p) => loadPackExtended(p.name, resolve(p.path)));

  let facts = null;
  if (factsPath) {
    facts = readJson(resolve(factsPath), diag, "facts-unreadable");
  } else {
    const extraPatterns = unique([
      ...packs.flatMap((p) => textList(p.detect?.files)),
      ...packs.flatMap((p) => (Array.isArray(p.covers) ? p.covers.filter(isObject).flatMap((e) => textList(e.files)) : [])),
      ...(knownPacks.packs || []).flatMap((p) => textList(p?.detect?.files)),
    ]);
    try {
      const collector = await import(new URL("./repo-facts.mjs", import.meta.url).href);
      facts = await collector.collectFacts(projectRoot, { extraPatterns });
    } catch (err) {
      diag("error", "facts-collector", `repo-facts.mjs failed (${err.message}); nothing is detected`);
    }
  }

  return buildGapReport({
    facts: facts || {},
    catalogue,
    packs,
    knownPacks,
    config: config.values || {},
    provenance: readProvenance(projectRoot, diag),
    acceptedGaps: readJson(join(projectRoot, ACCEPTED_GAPS_PATH), diag, "accepted-gaps-unreadable", { optional: true }),
    diagnostics,
  });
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
    result = { diagnostics: [{ level: "error", code: "gap-report", message: `gap-report failed: ${err.message}`, from: "gap-report" }] };
  }
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  process.exitCode = 0;
}
