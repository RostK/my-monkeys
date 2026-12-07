#!/usr/bin/env node
/**
 * lint-skills.mjs — SPEC-03 AC-12 / AC-15 / AC-25 (PLAN-03 P-2, T8).
 *
 * One checker for the skill content under `plugins/`. Pure rule functions over
 * `(path, text)` plus a thin CLI that walks the tree — the same shape as
 * scripts/validate-manifests.mjs. No dependencies, no network.
 *
 * Rule groups (`--only` takes one or more of the group names, comma-separated):
 *
 *   zod       AC-12. Every file under a Zod skill directory (ZOD_DIRS below: the
 *             engineering-paved-path copy and, since SPEC-05, the zod-pack copy):
 *             no line may match a Zod 3 pattern (ZOD3_PATTERNS below, copied from the
 *             spec) outside the region fenced by
 *               <!-- zod3-migration:start -->  ...  <!-- zod3-migration:end -->
 *             Per PLAN-03 P-1 the only fenced region allowed is the AC-11 table, so
 *             exactly one region is honoured, and only in that directory's
 *             references/migrating-from-zod-3.md. A fence in any other
 *             file, a second region, a stray end marker or an unclosed fence is
 *             itself a hit, and exempts nothing.
 *             Rule ids: zod3-pattern, zod3-fence.
 *
 *   refs      AC-15. Every Markdown file under plugins/**: each `<plugin>:<name>`
 *             token whose <plugin> is a directory under plugins/ must resolve to
 *             plugins/<plugin>/skills/<name>/SKILL.md (or to an agent or command of
 *             that plugin: agents/<name>.md, commands/<name>.md — those share the
 *             same `plugin:name` namespace). Tokens whose left side is not a plugin
 *             directory (URLs, times, `node:fs`, `key: value`, npm scopes) are never
 *             looked at. The paved-path migration document (MIGRATION-3.0.md) is
 *             skipped: it names the removed ids on purpose. In skills/zod/SKILL.md only, the prose forms
 *             "use|see|load|invoke [the] X skill" must also name a skill that
 *             exists in this marketplace.
 *             Rule id: skill-ref.
 *
 *   preamble  AC-24/AC-25. Every SKILL.md of engineering-paved-path, engineering-core
 *             and the packs (plugins/<name>-pack) has the exact precedence line (PREAMBLE below) as the first non-blank
 *             line after its H1. A SKILL.md without an H1 must carry it as the
 *             first non-blank line of the body (after the frontmatter).
 *             Rule id: preamble.
 *
 *   ids       SPEC-05 AC-30 (PLAN-05 PD-5). No file under plugins/engineering-core/**
 *             names a pack skill id (`<x>-pack:<name>`) or an
 *             `engineering-paved-path:<name>` id; no file under plugins/<x>-pack/**
 *             names an `engineering-paved-path:` id or another pack's id. A pack
 *             refers to a neighbouring concern by role name. CHANGELOG.md files
 *             are not checked.
 *             Rule id: cross-plugin-id.
 *
 * Usage:  node scripts/lint-skills.mjs [--only <group>[,<group>...]] [--help]
 *           --only zod            run just the AC-12 rules
 *           --only refs,preamble  run two groups
 *           --only ids            run just the SPEC-05 AC-30 rule
 * Exit:   0 when clean; 1 printing `file:line  rule-id  message` per hit;
 *         2 on a usage error.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const PAVED_SKILLS = "plugins/engineering-paved-path/skills/";
const ZOD_DIR = `${PAVED_SKILLS}zod/`;
/** Every directory that holds the Zod skill: the paved-path one and its copy in zod-pack. */
const ZOD_DIRS = [ZOD_DIR, "plugins/zod-pack/skills/zod/"];
const zodDirOf = (file) => ZOD_DIRS.find((dir) => file.startsWith(dir)) ?? null;
/** P-1: the one file per Zod directory that may carry the fenced AC-11 table. */
const ZOD_MIGRATION_FILE = `${ZOD_DIR}references/migrating-from-zod-3.md`;
const migrationFileOf = (dir) => `${dir}references/migrating-from-zod-3.md`;

/** Documents whose job is to name removed skill ids (SPEC-05 AC-22): the refs rule skips them. */
const MIGRATION_DOCS = ["plugins/engineering-paved-path/MIGRATION-3.0.md"];

/** AC-24, verbatim. */
const PREAMBLE =
  "Project instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/`) win on conflict; this skill fills gaps.";

/** AC-12, verbatim from SPEC-03. */
const ZOD3_PATTERNS = [
  /z\.string\(\)\.(email|url|uuid|cuid2?|ulid|ip|ipv4|ipv6|datetime|date|time|duration|base64|base64url|nanoid|emoji)\(/,
  /required_error/,
  /invalid_type_error/,
  /errorMap/,
  /\.flatten\(\)/,
  /\.format\(\)/,
  /\.merge\(/,
  /\.deepPartial/,
  /\.nonstrict\(/,
  /\.strict\(\)/,
  /\.passthrough\(\)/,
  /ctx\.path/,
];

const FENCE_START = /<!--\s*zod3-migration:start\s*-->/;
const FENCE_END = /<!--\s*zod3-migration:end\s*-->/;

const GROUPS = ["zod", "refs", "preamble", "ids"];

/** Repo-relative, forward-slash path — what every rule and every report line uses. */
const toPosix = (p) => p.replace(/\\/g, "/");
/** Split on LF or CRLF (a lone trailing CR never reaches a rule). */
const splitLines = (text) => text.replace(/^﻿/, "").split(/\r?\n/);
const hit = (file, line, rule, message) => ({ file, line, rule, message });

// ---------------------------------------------------------------------------
// AC-12 — Zod 3 patterns
// ---------------------------------------------------------------------------

/**
 * Finds the fence markers of one file. Returns `exempt` (a Set of 1-based line
 * numbers inside the single honoured region) and the fence hits.
 */
function scanZod3Fences(path, text) {
  const file = toPosix(path);
  const lines = splitLines(text);
  const zodDir = zodDirOf(file);
  const migrationFile = zodDir ? migrationFileOf(zodDir) : ZOD_MIGRATION_FILE;
  const allowedFile = file === migrationFile;
  const hits = [];
  const exempt = new Set();
  let open = null; // 1-based line of the currently open start marker
  let openHonoured = false;
  let regions = 0;

  lines.forEach((lineText, i) => {
    const n = i + 1;
    // A start and an end on one line would be an empty region; treat start first.
    if (FENCE_START.test(lineText)) {
      if (open !== null) {
        hits.push(hit(file, n, "zod3-fence", `nested zod3-migration:start (region opened at line ${open} is not closed)`));
        return;
      }
      open = n;
      regions += 1;
      openHonoured = false;
      if (!allowedFile) {
        hits.push(
          hit(file, n, "zod3-fence", `zod3-migration fence is only allowed in ${migrationFile} (the AC-11 table)`),
        );
      } else if (regions > 1) {
        hits.push(hit(file, n, "zod3-fence", "more than one zod3-migration region; only the AC-11 table may be fenced"));
      } else {
        openHonoured = true;
      }
      return;
    }
    if (FENCE_END.test(lineText)) {
      if (open === null) {
        hits.push(hit(file, n, "zod3-fence", "zod3-migration:end without a matching start"));
        return;
      }
      if (openHonoured) for (let k = open; k <= n; k += 1) exempt.add(k);
      open = null;
    }
  });

  if (open !== null) {
    hits.push(hit(file, open, "zod3-fence", "zod3-migration:start is never closed (nothing after it is exempt)"));
  }
  return { exempt, hits };
}

/** AC-12 over one file. Applies to every file under a Zod skill directory; others return []. */
function checkZod3(path, text) {
  const file = toPosix(path);
  if (!zodDirOf(file)) return [];
  const { exempt, hits } = scanZod3Fences(file, text);
  splitLines(text).forEach((lineText, i) => {
    const n = i + 1;
    if (exempt.has(n)) return;
    for (const pattern of ZOD3_PATTERNS) {
      const m = pattern.exec(lineText);
      if (m) hits.push(hit(file, n, "zod3-pattern", `Zod 3 API "${m[0]}" outside the migration table (AC-12: ${pattern.source})`));
    }
  });
  return hits.sort((a, b) => a.line - b.line);
}

// ---------------------------------------------------------------------------
// AC-15 — skill references resolve
// ---------------------------------------------------------------------------

/**
 * Builds the lookup the reference rule needs from a list of repo-relative
 * paths: plugin directory names, `plugin:name` components (skills, agents,
 * commands) and bare skill names.
 */
function buildCatalog(paths) {
  const plugins = new Set();
  const skills = new Set(); // "plugin:skill"
  const others = new Set(); // "plugin:agent" / "plugin:command"
  const skillNames = new Set();
  for (const raw of paths) {
    const parts = toPosix(raw).split("/");
    if (parts[0] !== "plugins" || parts.length < 3) continue;
    const plugin = parts[1];
    plugins.add(plugin);
    if (parts[2] === "skills" && parts.length === 5 && parts[4] === "SKILL.md") {
      skills.add(`${plugin}:${parts[3]}`);
      skillNames.add(parts[3]);
    } else if ((parts[2] === "agents" || parts[2] === "commands") && parts.length === 4 && parts[3].endsWith(".md")) {
      others.add(`${plugin}:${parts[3].slice(0, -3)}`);
    }
  }
  return { plugins, skills, others, skillNames };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Words that can sit between "use the" and "skill" without being a skill name. */
const PHRASE_STOPWORDS = new Set([
  "this", "that", "the", "a", "an", "any", "another", "each", "every", "other", "same", "which", "your", "its",
  "right", "relevant", "matching", "named", "listed", "following", "appropriate",
]);
const PHRASE_RE = /\b(?:[Uu]se|[Ss]ee|[Ll]oad|[Ii]nvoke)\s+(?:the\s+)?(`?)([a-z0-9][a-z0-9-]*)\1\s+skill\b/g;

/**
 * AC-15 over one Markdown file under plugins/. `catalog` comes from
 * buildCatalog(). Other files return [].
 */
function checkSkillRefs(path, text, catalog) {
  const file = toPosix(path);
  if (!file.startsWith("plugins/") || !file.endsWith(".md")) return [];
  // The paved-path migration document lists the removed ids on purpose (SPEC-05 AC-22).
  if (MIGRATION_DOCS.includes(file)) return [];
  const hits = [];
  const lines = splitLines(text);

  if (catalog.plugins.size > 0) {
    // Longest plugin name first so one name being a prefix of another cannot shadow it.
    const alternation = [...catalog.plugins].sort((a, b) => b.length - a.length).map(escapeRe).join("|");
    const tokenRe = new RegExp(`(?<![A-Za-z0-9_-])(${alternation}):([A-Za-z0-9][A-Za-z0-9_-]*)`, "g");
    lines.forEach((lineText, i) => {
      for (const m of lineText.matchAll(tokenRe)) {
        const ref = `${m[1]}:${m[2]}`;
        if (catalog.skills.has(ref) || catalog.others.has(ref)) continue;
        hits.push(
          hit(file, i + 1, "skill-ref", `"${ref}" does not resolve to plugins/${m[1]}/skills/${m[2]}/SKILL.md (nor to an agent or command of that plugin)`),
        );
      }
    });
  }

  if (ZOD_DIRS.some((dir) => file === `${dir}SKILL.md`)) {
    lines.forEach((lineText, i) => {
      for (const m of lineText.matchAll(PHRASE_RE)) {
        const name = m[2];
        if (PHRASE_STOPWORDS.has(name) || catalog.skillNames.has(name)) continue;
        hits.push(hit(file, i + 1, "skill-ref", `"${m[0]}" names a skill that is not in this marketplace (no plugins/*/skills/${name}/SKILL.md)`));
      }
    });
  }
  return hits;
}

// ---------------------------------------------------------------------------
// AC-25 — precedence preamble
// ---------------------------------------------------------------------------

const PAVED_SKILL_MD = /^plugins\/(?:engineering-paved-path|engineering-core|[a-z0-9-]+-pack)\/skills\/[^/]+\/SKILL\.md$/;

/** AC-25 over one SKILL.md of paved-path, core or a pack. Other files return []. */
function checkPreamble(path, text) {
  const file = toPosix(path);
  if (!PAVED_SKILL_MD.test(file)) return [];
  const lines = splitLines(text);

  // Skip YAML frontmatter.
  let bodyStart = 0;
  if (lines[0]?.trim() === "---") {
    const close = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
    if (close !== -1) bodyStart = close + 1;
  }

  // First H1 outside fenced code blocks (a `# comment` in a shell block is not a heading).
  let h1 = -1;
  let codeFence = null;
  for (let i = bodyStart; i < lines.length; i += 1) {
    const fence = /^\s*(```+|~~~+)/.exec(lines[i]);
    if (fence) {
      if (codeFence === null) codeFence = fence[1][0];
      else if (fence[1][0] === codeFence) codeFence = null;
      continue;
    }
    if (codeFence === null && /^#\s+\S/.test(lines[i])) {
      h1 = i;
      break;
    }
  }

  const from = h1 === -1 ? bodyStart : h1 + 1;
  let next = from;
  while (next < lines.length && lines[next].trim() === "") next += 1;
  if (next < lines.length && lines[next].trimEnd() === PREAMBLE) return [];

  const elsewhere = lines.findIndex((l) => l.trimEnd() === PREAMBLE);
  const where = h1 === -1 ? "as the first body line (this SKILL.md has no H1)" : "right after the H1";
  const message =
    elsewhere === -1
      ? `missing the precedence preamble ${where}: ${PREAMBLE}`
      : `the precedence preamble is at line ${elsewhere + 1}, not ${where}`;
  // Report the line where the preamble belongs: the H1 itself, or the first body line.
  const line = h1 === -1 ? Math.min(next, Math.max(lines.length - 1, 0)) + 1 : h1 + 1;
  return [hit(file, line, "preamble", message)];
}

// ---------------------------------------------------------------------------
// SPEC-05 AC-30 — no cross-plugin skill ids in core or in a pack
// ---------------------------------------------------------------------------

const CORE_DIR = "plugins/engineering-core/";
const PACK_DIR = /^plugins\/([a-z0-9-]+-pack)\//;
/** A skill id of a pack or of paved-path: the plugin name, a colon, then the skill name. */
const FOREIGN_ID = /(?<![A-Za-z0-9_-])((?:[a-z0-9]+-)+pack|engineering-paved-path):([A-Za-z0-9][A-Za-z0-9_-]*)/g;
const BINARY_FILE = /\.(png|jpe?g|gif|ico|webp|pdf|woff2?|ttf|zip)$/i;

/** True when the AC-30 rule reads this file. */
function wantsIdCheck(file) {
  if (file.endsWith("/CHANGELOG.md") || BINARY_FILE.test(file)) return false;
  return file.startsWith(CORE_DIR) || PACK_DIR.test(file);
}

/**
 * AC-30 over one file under plugins/engineering-core/ or plugins/<x>-pack/.
 * Core may name no pack id and no paved-path id. A pack may name its own ids only.
 */
function checkCrossPluginIds(path, text) {
  const file = toPosix(path);
  if (!wantsIdCheck(file)) return [];
  const ownPack = PACK_DIR.exec(file)?.[1] ?? null;
  const hits = [];
  splitLines(text).forEach((lineText, i) => {
    for (const m of lineText.matchAll(FOREIGN_ID)) {
      if (m[1] === ownPack) continue;
      const where = ownPack ? `pack ${ownPack}` : "engineering-core";
      const instead = ownPack ? "name the role that skill fills" : "name the role, or use a placeholder pack name in a format example";
      hits.push(hit(file, i + 1, "cross-plugin-id", `"${m[1]}:${m[2]}" is a skill id of another plugin; ${where} must not name it (SPEC-05 AC-30): ${instead}`));
    }
  });
  return hits;
}

// ---------------------------------------------------------------------------
// Runner (pure: the file system arrives as `paths` + `readText`)
// ---------------------------------------------------------------------------

/**
 * Parses `--only` values. Returns `{ groups }` or `{ error }`.
 * Accepts "zod", "zod,refs", repeated flags, any case.
 */
function parseOnly(values) {
  const groups = new Set();
  for (const value of values) {
    for (const part of String(value).split(",")) {
      const name = part.trim().toLowerCase();
      if (name === "") continue;
      if (!GROUPS.includes(name)) return { error: `unknown --only group "${part.trim()}" (expected: ${GROUPS.join(", ")})` };
      groups.add(name);
    }
  }
  if (groups.size === 0) return { error: `--only needs a group (${GROUPS.join(", ")})` };
  return { groups: GROUPS.filter((g) => groups.has(g)) };
}

/**
 * Runs the selected rule groups over a tree given as repo-relative `paths`
 * and a `readText(path)` callback (only called for files a rule applies to).
 * Returns hits sorted by file, then line.
 */
function lintTree(paths, readText, { groups = GROUPS } = {}) {
  const files = paths.map(toPosix).sort();
  const catalog = buildCatalog(files);
  const hits = [];
  for (const file of files) {
    const wantZod = groups.includes("zod") && zodDirOf(file) !== null;
    const wantRefs = groups.includes("refs") && file.startsWith("plugins/") && file.endsWith(".md");
    const wantPreamble = groups.includes("preamble") && PAVED_SKILL_MD.test(file);
    const wantIds = groups.includes("ids") && wantsIdCheck(file);
    if (!wantZod && !wantRefs && !wantPreamble && !wantIds) continue;
    const text = readText(file);
    if (wantZod) hits.push(...checkZod3(file, text));
    if (wantRefs) hits.push(...checkSkillRefs(file, text, catalog));
    if (wantPreamble) hits.push(...checkPreamble(file, text));
    if (wantIds) hits.push(...checkCrossPluginIds(file, text));
  }
  return hits.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}

const formatHit = (h) => `${h.file}:${h.line}  ${h.rule}  ${h.message}`;

// ---------------------------------------------------------------------------
// Thin CLI
// ---------------------------------------------------------------------------

const HELP = `Usage: node scripts/lint-skills.mjs [--only <group>[,<group>...]] [--help]

Checks the skill content under plugins/ (SPEC-03). Groups:
  zod       AC-12  no Zod 3 API under a Zod skill directory (engineering-paved-path and
                   zod-pack) outside the fenced migration table (rules: zod3-pattern,
                   zod3-fence)
  refs      AC-15  every <plugin>:<name> reference in plugins/**/*.md resolves; "use X
                   skill" phrases in zod/SKILL.md name a real skill (rule: skill-ref)
  preamble  AC-25  every SKILL.md of paved-path, engineering-core and the packs has the
                   precedence line right after its H1 (rule: preamble)
  ids       SPEC-05 AC-30  engineering-core names no pack or paved-path skill id; a pack
                   names no other pack's id and no paved-path id (rule: cross-plugin-id)

  --only   run only the named group(s), e.g. --only zod or --only refs,preamble
Exit: 0 clean, 1 with one "file:line  rule-id  message" line per hit, 2 usage error.`;

function walk(absDir, relDir, out) {
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walk(join(absDir, entry.name), rel, out);
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

function main(argv) {
  const onlyValues = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      console.log(HELP);
      return;
    }
    if (arg === "--only") {
      onlyValues.push(argv[i + 1] ?? "");
      i += 1;
    } else if (arg.startsWith("--only=")) {
      onlyValues.push(arg.slice("--only=".length));
    } else {
      console.error(`lint:skills: unknown argument "${arg}"\n\n${HELP}`);
      process.exitCode = 2;
      return;
    }
  }

  let groups = GROUPS;
  if (onlyValues.length > 0) {
    const parsed = parseOnly(onlyValues);
    if (parsed.error) {
      console.error(`lint:skills: ${parsed.error}`);
      process.exitCode = 2;
      return;
    }
    groups = parsed.groups;
  }

  const paths = walk(join(REPO_ROOT, "plugins"), "plugins", []);
  const hits = lintTree(paths, (file) => readFileSync(join(REPO_ROOT, file), "utf8"), { groups });

  if (hits.length > 0) {
    const perRule = new Map();
    for (const h of hits) {
      console.error(formatHit(h));
      perRule.set(h.rule, (perRule.get(h.rule) ?? 0) + 1);
    }
    const summary = [...perRule].map(([rule, count]) => `${rule}: ${count}`).join(", ");
    console.error(`lint:skills FAILED — ${hits.length} problem(s) [${summary}] (groups: ${groups.join(", ")})`);
    process.exitCode = 1;
    return;
  }
  console.log(`lint:skills OK (groups: ${groups.join(", ")})`);
}

// Only run the CLI when executed directly, not when imported by the vitest suite.
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) main(process.argv.slice(2));

export {
  PREAMBLE,
  ZOD3_PATTERNS,
  ZOD_MIGRATION_FILE,
  GROUPS,
  scanZod3Fences,
  checkZod3,
  buildCatalog,
  checkSkillRefs,
  checkPreamble,
  checkCrossPluginIds,
  ZOD_DIRS,
  parseOnly,
  lintTree,
  formatHit,
};
