#!/usr/bin/env node
// vendor-skill: pinned vendoring of a third-party skill into the consumer repository
// (SPEC-06 AC-25…AC-28, AC-30, AC-32, EC-5, EC-6, EC-8, UT-1; PLAN-06 T3, PD-2, PD-3, PD-4,
// PD-6, D-17).
//
// A skill is fetched at a pinned commit, written to the staging directory
// `.claude/engineering/staged-skills/<name>/` (which Claude Code does not load skills from)
// with a `provenance.json` record beside its SKILL.md, and copied to `.claude/skills/<name>/`
// only by `promote`, the person's approval. No other subcommand writes under `.claude/skills/`.
// A drafted skill is written by hand into `<stagedDir>/<name>/` (`list` prints `stagedDir`)
// and registered with `record-draft`.
//
// The staging index `.claude/engineering/staged-skills/.index.json` (outside every skill
// folder) remembers what `stage` / `record-draft` wrote: kind, url, ref, subdir, seam. `promote`
// refuses a record that disagrees with it, and re-verifies an adopted skill against the
// upstream at the recorded commit, so a record edited in the staging folder cannot widen
// what is approved.
//
// Dependency-free: Node built-ins and the `git` binary. User input never reaches a shell
// (execFileSync with argument arrays). Upstream content is data: it is hashed, copied and
// scanned with a plain pattern list, never executed or interpreted.
//
// CLI:  node vendor-skill.mjs [--project <dir>] <subcommand> [--] <positionals> [<flags>]
//       Order is strict: `--project` only before the subcommand; then exactly the
//       subcommand's positionals (none may start with "-" or contain whitespace or control
//       characters); then only that subcommand's own flags. `--` before the positionals ends
//       options (no flag may follow). Anything else is a `usage` error.
//         resolve <url> <ref>
//         preview <url> <sha> <subdir>
//         stage   <url> <sha> <subdir> <name> [--targets <json>] [--license-ack] [--replace]
//         record-draft <name> [--sources <json>] [--local-sources <json>] [--targets <json>]
//         promote <name> [--accept-local-changes] [--replace] [--no-upstream-check]
//         compare <name>
//         list
//       Prints one JSON object on stdout. Success: `ok: true`, exit 0. Failure:
//       `{ ok: false, command, code, message, ... }`, exit 1; `promote` on a staged file that
//       differs from the upstream or the record exits 2 (code `hash-mismatch`).
//
// URLs: https://host/path, ssh://[user@]host/path and user@host:path. Local paths and file://
//   only when ENGINEERING_SETUP_FIXTURES or VENDOR_SKILL_ALLOW_LOCAL=1 is set (tests, evals).
//   Rejected always: a leading "-", whitespace or control characters, "<transport>::<address>"
//   (ext:: and other remote helpers run commands), credentials in an https URL, http://.
//   git runs with an allow-listed environment, no system or global config, no credential
//   helper, no prompts, GIT_ALLOW_PROTOCOL limited to the URL's own transport and a timeout.
//
// Eval seam (PD-3): with ENGINEERING_SETUP_FIXTURES=<dir>, a URL maps to
//   <dir>/upstream/<name>/, where <name> is the URL's last path segment minus ".git". That
//   directory is a plain tree; its "commit SHA" is the tree hash below (seamTreeSha), which
//   `resolve` returns for any ref. git is never run in this mode, so no network call happens.
//   Records written in this mode carry `seam: true`; promote and compare refuse them without it.
//
// Library: import { STAGED_SKILLS_DIR, SKILLS_DIR, PROVENANCE_FILE, run, ... } from "./vendor-skill.mjs";

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync,
  statSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Where adopted and drafted skills wait for review (PD-6). Claude Code does not load skills from here. */
export const STAGED_SKILLS_DIR = ".claude/engineering/staged-skills";
/** Where an approved skill lives; only `promote` writes here. */
export const SKILLS_DIR = ".claude/skills";
/** The provenance record beside SKILL.md (PD-4). */
export const PROVENANCE_FILE = "provenance.json";
export const SKILL_FILE = "SKILL.md";
/** The staging index, inside STAGED_SKILLS_DIR; its leading "." keeps it apart from skill names. */
export const STAGING_INDEX_FILE = ".index.json";
/** PD-3: the eval-only seam. */
export const FIXTURES_ENV = "ENGINEERING_SETUP_FIXTURES";
/** Tests only: accept local paths and file:// URLs for real git fetches. */
export const ALLOW_LOCAL_ENV = "VENDOR_SKILL_ALLOW_LOCAL";

/** Limits checked before any file content is read. */
export const MAX_FILES = 500;
export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
/** Total `content` characters `preview` prints across all files. */
export const MAX_PREVIEW_CHARS = 400_000;
export const GIT_TIMEOUT_MS = 120_000;
const MAX_FLAG_TEXT = 160;

export class VendorError extends Error {
  constructor(code, message, details = {}, exitCode = 1) {
    super(message);
    this.code = code;
    this.details = details;
    this.exitCode = exitCode;
  }
}
const fail = (code, message, details, exitCode) => {
  throw new VendorError(code, message, details, exitCode);
};

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const toPosix = (p) => p.split(sep).join("/");
const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;
const FULL_SHA_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const CONTROL_OR_SPACE = /[\s\x00-\x1f\x7f]/;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\..*)?$/i;
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

export function checkName(name) {
  if (typeof name !== "string" || name.length > 64 || !NAME_RE.test(name) || WINDOWS_RESERVED.test(name)) {
    fail("bad-name", `skill name ${JSON.stringify(name)} must match ^[a-z0-9][a-z0-9-]*$ (at most 64 characters) and not be a reserved device name`);
  }
  return name;
}

export const isFullSha = (ref) => typeof ref === "string" && FULL_SHA_RE.test(ref.toLowerCase());

export function checkRef(ref) {
  if (typeof ref !== "string" || ref.length === 0 || ref.length > 255 || !REF_RE.test(ref)
    || ref.includes("..") || ref.includes("//") || ref.endsWith("/") || ref.endsWith(".") || ref.endsWith(".lock")) {
    fail("bad-ref", `ref ${JSON.stringify(ref)} is not a branch, tag or commit SHA this tool accepts`);
  }
  return ref;
}

export function checkSha(sha) {
  if (!isFullSha(sha)) {
    fail("not-a-sha", `${JSON.stringify(sha)} is not a full commit SHA; resolve a branch or tag first with \`resolve <url> <ref>\` and pass the SHA it prints`);
  }
  return sha.toLowerCase();
}

/** True when local paths and file:// URLs are accepted (eval seam or tests). */
export const localAllowed = (env) => Boolean(seamDir(env)) || env[ALLOW_LOCAL_ENV] === "1";

/**
 * Classifies an upstream URL, or throws `bad-url`. Returns { kind: "https"|"ssh"|"local", url }.
 */
export function classifyUrl(url, { allowLocal = false } = {}) {
  const bad = (why) => fail("bad-url", `URL ${JSON.stringify(url)} refused: ${why}`);
  if (typeof url !== "string" || url.length === 0 || url.length > 2048) bad("empty or too long");
  if (url.startsWith("-")) bad("it starts with \"-\"");
  if (CONTROL_OR_SPACE.test(url)) bad("it contains whitespace or control characters");
  if (url.includes("::")) bad("the <transport>::<address> form is not accepted (ext:: and other remote helpers run commands)");
  if (/^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(?::\d{1,5})?(?:\/[^?#]*)?$/.test(url)) return { kind: "https", url };
  if (/^ssh:\/\/(?:[A-Za-z0-9][A-Za-z0-9._-]*@)?[A-Za-z0-9][A-Za-z0-9.-]*(?::\d{1,5})?\/[^?#]*$/.test(url)) return { kind: "ssh", url };
  if (/^[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9.-]*:(?!-)[^:]+$/.test(url)) return { kind: "ssh", url };
  const looksLocal = /^file:\/\//i.test(url) || isAbsolute(url) || /^[A-Za-z]:[\\/]/.test(url);
  if (looksLocal) {
    if (!allowLocal) bad("local paths and file:// URLs are accepted only by tests and the eval seam");
    return { kind: "local", url };
  }
  if (/^https:\/\/[^/]*@/.test(url)) bad("credentials in the URL are not accepted (they would be written to the provenance record)");
  return bad("only https://host/path, ssh://host/path and user@host:path URLs are accepted");
}

/** Why a repository-relative path cannot be written safely on every platform, or null. */
export function unsafePathReason(p) {
  if (typeof p !== "string" || p.length === 0) return "empty path";
  if (p.startsWith("/") || /^[A-Za-z]:/.test(p)) return "absolute path";
  if (/[\\:*?"<>|\x00-\x1f]/.test(p)) return "a character that is not portable in a file name";
  for (const seg of p.split("/")) {
    if (seg === "") return "an empty path segment";
    if (seg === "." || seg === "..") return "a \".\" or \"..\" segment (path traversal)";
    if (/[. ]$/.test(seg)) return "a segment ending in a dot or a space";
    if (WINDOWS_RESERVED.test(seg)) return "a reserved device name";
    if (seg.toLowerCase() === ".git") return "a \".git\" segment";
  }
  return null;
}

/** "." or "" is the repository root; otherwise a relative `/`-separated path without "..". */
export function normalizeSubdir(subdir) {
  if (typeof subdir !== "string") fail("bad-subdir", "subdir is required");
  const s = subdir.replace(/^\.\/+/, "").replace(/\/+$/, "");
  if (s === "." || s === "") return "";
  const problem = unsafePathReason(s);
  if (problem || s.startsWith("-")) fail("bad-subdir", `subdir ${JSON.stringify(subdir)} refused: ${problem || "it starts with \"-\""}`);
  return s;
}

/**
 * D-17 and its CLAUDE.md sibling: a path Claude Code would act on when it reads a file beside
 * it. Returns { code, message } or null.
 */
export function claudePathProblem(p) {
  for (const seg of p.split("/")) {
    const s = seg.toLowerCase();
    if (s === ".claude") return { code: "claude-segment", message: "a path segment is named .claude: Claude Code would load it from the staging directory (D-17)" };
    if (s === "claude.md" || s === "claude.local.md") return { code: "claude-memory-file", message: "a CLAUDE.md memory file: Claude Code would load it when it reads a file beside it" };
  }
  return null;
}

const GIT_METADATA = new Set([".gitignore", ".gitattributes", ".gitmodules"]);
const isGitMetadata = (p) => GIT_METADATA.has(p.split("/").pop().toLowerCase());

/**
 * Refusals that depend only on the relative paths of a skill's files: unsafe paths, D-17,
 * CLAUDE.md, a provenance.json in any case, and names that collide on a case-insensitive
 * file system at any directory level. `ownRecord` names the one path that is the record itself.
 */
export function pathRefusals(paths, { ownRecord = null } = {}) {
  const out = [];
  const seen = new Map();
  for (const p of paths) {
    const unsafe = unsafePathReason(p);
    if (unsafe) { out.push({ code: "unsafe-path", path: p, message: `path cannot be written safely: ${unsafe}` }); continue; }
    const claude = claudePathProblem(p);
    if (claude) out.push({ code: claude.code, path: p, message: claude.message });
    if (p.toLowerCase() === PROVENANCE_FILE && p !== ownRecord) {
      out.push({ code: "provenance-collision", path: p, message: `the tree holds its own ${PROVENANCE_FILE}, where the record goes` });
    }
    const segs = p.split("/");
    for (let i = 1; i <= segs.length; i += 1) {
      const prefix = segs.slice(0, i).join("/");
      const lower = prefix.toLowerCase();
      const prior = seen.get(lower);
      if (prior === undefined) seen.set(lower, prefix);
      else if (prior !== prefix) {
        out.push({ code: "case-collision", path: p, message: `${prefix} differs from ${prior} only in case` });
        break;
      }
    }
  }
  return out;
}

export function parseTargets(json) {
  if (json === undefined) return {};
  let v;
  try { v = JSON.parse(json); } catch (err) { fail("bad-json", `--targets is not valid JSON (${err.message})`); }
  const problem = targetsProblem(v);
  if (problem) fail("bad-json", `--targets: ${problem}`);
  return Object.fromEntries(Object.entries(v).map(([dep, majors]) => [dep, [...new Set(majors)].sort((a, b) => a - b)]));
}

function targetsProblem(v) {
  if (!isObject(v)) return "must be a JSON object { \"<dependency>\": [<major>, ...] }";
  for (const [dep, majors] of Object.entries(v)) {
    if (dep.trim() === "" || !Array.isArray(majors) || majors.length === 0 || !majors.every((m) => Number.isInteger(m) && m >= 0)) {
      return `"${dep}" must be a non-empty array of major versions (non-negative integers)`;
    }
  }
  return null;
}

const SOURCE_RE = /^https?:\/\/\S+$/;

/** `--sources`: a JSON array of http(s) URLs. It may be empty only when local sources are given. */
export function parseSources(json, { allowEmpty = false } = {}) {
  let v;
  try { v = JSON.parse(json); } catch (err) { fail("bad-json", `--sources is not valid JSON (${err.message})`); }
  if (!Array.isArray(v) || (v.length === 0 && !allowEmpty) || !v.every((s) => typeof s === "string" && SOURCE_RE.test(s))) {
    fail("bad-json", "--sources must be a non-empty JSON array of http(s) URLs");
  }
  return [...new Set(v)];
}

/**
 * `--local-sources`: a JSON array of repository-relative paths of files the draft rests on (an
 * ADR, a rules file, existing code). Each becomes { path, sha256 }, the file's hash now, so a
 * later reader can tell whether the file changed since the draft. A path must name an existing
 * file inside the project and outside the staging and skills directories.
 */
export function parseLocalSources(root, json) {
  let v;
  try { v = JSON.parse(json); } catch (err) { fail("bad-json", `--local-sources is not valid JSON (${err.message})`); }
  if (!Array.isArray(v) || v.length === 0 || !v.every((s) => typeof s === "string" && s.trim() !== "")) {
    fail("bad-json", "--local-sources must be a non-empty JSON array of repository-relative file paths");
  }
  const out = new Map();
  for (const given of v) {
    const path = given.trim().replace(/\\/g, "/").replace(/^\.\//, "");
    if (isAbsolute(path) || /^[A-Za-z]:/.test(path) || path.split("/").includes("..")) {
      fail("bad-local-source", `--local-sources: ${JSON.stringify(given)} must be a path relative to the repository root, with no ".." segment`);
    }
    const abs = resolve(root, path);
    if (!isInside(root, abs)) fail("bad-local-source", `--local-sources: ${JSON.stringify(given)} is outside the project`);
    let buf;
    try {
      if (!statSync(abs).isFile()) throw new Error("not a file");
      buf = readFileSync(abs);
    } catch {
      fail("bad-local-source", `--local-sources: ${JSON.stringify(given)} is not a readable file in this repository`);
    }
    out.set(path, { path, sha256: sha256(buf) });
  }
  return [...out.values()];
}

// ---------------------------------------------------------------------------
// The record (hand-written twin of schemas/skill-provenance.schema.json)
// ---------------------------------------------------------------------------

const ADOPTED_KEYS = new Set(["$schema", "kind", "status", "url", "ref", "subdir", "vendoredAt", "license", "targets", "files", "localChanges", "approvedAt", "seam", "verifiedAgainst"]);
const DRAFTED_KEYS = new Set(["$schema", "kind", "status", "sources", "localSources", "targets", "draftedAt", "files", "approvedAt"]);

function recordPathProblem(p) {
  return unsafePathReason(p) || claudePathProblem(p)?.message || null;
}

function filesProblem(files, key) {
  if (!Array.isArray(files)) return `"${key}" must be an array`;
  for (const [i, f] of files.entries()) {
    if (!isObject(f) || Object.keys(f).some((k) => !["path", "size", "sha256", "status"].includes(k))) return `"${key}[${i}]" has unexpected keys`;
    const pathProblem = recordPathProblem(f.path);
    if (pathProblem) return `"${key}[${i}].path": ${pathProblem}`;
    if (key === "localChanges") {
      if (!["modified", "added", "removed"].includes(f.status)) return `"${key}[${i}].status" must be modified, added or removed`;
      if (f.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(f.sha256)) return `"${key}[${i}].sha256" must be 64 hex characters`;
      if (f.size !== undefined) return `"${key}[${i}]" has unexpected keys`;
    } else {
      if (f.status !== undefined) return `"${key}[${i}]" has unexpected keys`;
      if (!Number.isInteger(f.size) || f.size < 0) return `"${key}[${i}].size" must be a non-negative integer`;
      if (typeof f.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(f.sha256)) return `"${key}[${i}].sha256" must be 64 hex characters`;
    }
  }
  return null;
}

/** The first way `rec` breaks the record schema, or null. */
export function recordProblem(rec) {
  if (!isObject(rec)) return "the record is not a JSON object";
  const ts = (k, required) => (rec[k] === undefined ? (required ? `"${k}" is required` : null) : TIMESTAMP_RE.test(String(rec[k])) ? null : `"${k}" must be an ISO 8601 UTC timestamp`);
  if (rec.kind === "adopted") {
    const extra = Object.keys(rec).find((k) => !ADOPTED_KEYS.has(k));
    if (extra) return `unexpected key "${extra}" in an adopted record`;
    if (!["pending-review", "approved"].includes(rec.status)) return "\"status\" must be pending-review or approved";
    if (typeof rec.url !== "string" || rec.url === "" || /^https?:\/\/[^/]*@/i.test(rec.url)) return "\"url\" must be a URL without credentials";
    if (!isFullSha(rec.ref) || rec.ref !== rec.ref.toLowerCase()) return "\"ref\" must be a full lower-case commit SHA";
    if (typeof rec.subdir !== "string" || (rec.subdir !== "." && unsafePathReason(rec.subdir))) return "\"subdir\" must be \".\" or a relative path without \"..\"";
    if (typeof rec.license !== "string" || rec.license === "") return "\"license\" must be a non-empty string";
    const t = targetsProblem(rec.targets);
    if (t) return `"targets" ${t}`;
    const f = filesProblem(rec.files, "files") || (Array.isArray(rec.files) && rec.files.length === 0 ? "\"files\" must not be empty" : null);
    if (f) return f;
    if (rec.localChanges !== undefined) { const l = filesProblem(rec.localChanges, "localChanges"); if (l) return l; }
    if (rec.seam !== undefined && typeof rec.seam !== "boolean") return "\"seam\" must be a boolean";
    if (rec.verifiedAgainst !== undefined && !["upstream", "record"].includes(rec.verifiedAgainst)) return "\"verifiedAgainst\" must be upstream or record";
    return ts("vendoredAt", true) || ts("approvedAt", rec.status === "approved");
  }
  if (rec.kind === "drafted") {
    const extra = Object.keys(rec).find((k) => !DRAFTED_KEYS.has(k));
    if (extra) return `unexpected key "${extra}" in a drafted record`;
    if (!["draft", "approved"].includes(rec.status)) return "\"status\" must be draft or approved";
    const local = rec.localSources;
    if (local !== undefined && (!Array.isArray(local) || local.length === 0 || !local.every((s) => isObject(s) && Object.keys(s).every((k) => k === "path" || k === "sha256") && typeof s.path === "string" && s.path !== "" && typeof s.sha256 === "string" && /^[0-9a-f]{64}$/.test(s.sha256)))) return "\"localSources\" must be a non-empty array of { path, sha256 }";
    if (!Array.isArray(rec.sources) || !rec.sources.every((s) => typeof s === "string" && SOURCE_RE.test(s))) return "\"sources\" must be an array of http(s) URLs";
    if (rec.sources.length === 0 && local === undefined) return "\"sources\" must be a non-empty array of http(s) URLs unless \"localSources\" is given";
    const t = targetsProblem(rec.targets);
    if (t) return `"targets" ${t}`;
    const f = filesProblem(rec.files, "files");
    if (f) return f;
    return ts("draftedAt", true) || ts("approvedAt", rec.status === "approved");
  }
  return "\"kind\" must be adopted or drafted";
}

// ---------------------------------------------------------------------------
// Licence detection (AC-26, EC-5)
// ---------------------------------------------------------------------------

const PERMISSIVE = new Set([
  "MIT", "MIT-0", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "Unlicense", "0BSD", "CC0-1.0",
  "CC-BY-3.0", "CC-BY-4.0", "Zlib", "BSL-1.0",
]);
const RESTRICTED = /^(?:A|L)?GPL-|^MPL-|^EPL-|^EUPL-|^CDDL-|^OSL-|^SSPL|^BUSL|^CPAL|^MS-RL|^Elastic|^Hippocratic|^PolyForm|^LicenseRef-(?:Commons-Clause|NonCommercial|PolyForm)|^CC-BY-(?:.*-)?(?:NC|ND|SA)(?:-|$)/i;

/** "permissive" | "copyleft-or-restricted" | "unknown" for an SPDX id or simple expression. */
export function classifyLicense(expr) {
  if (typeof expr !== "string" || expr.trim() === "" || expr === "unknown") return "unknown";
  const s = expr.trim().replace(/^\((.*)\)$/, "$1");
  if (/^SEE LICEN[CS]E IN/i.test(s)) return "unknown";
  if (s.toUpperCase() === "UNLICENSED") return "copyleft-or-restricted";
  const ands = s.split(/\s+AND\s+/i);
  if (ands.length > 1) {
    const cs = ands.map(classifyLicense);
    if (cs.includes("copyleft-or-restricted")) return "copyleft-or-restricted";
    return cs.every((c) => c === "permissive") ? "permissive" : "unknown";
  }
  const ors = s.split(/\s+OR\s+/i);
  if (ors.length > 1) {
    const cs = ors.map(classifyLicense);
    if (cs.includes("permissive")) return "permissive";
    return cs.every((c) => c === "copyleft-or-restricted") ? "copyleft-or-restricted" : "unknown";
  }
  const id = s.replace(/\s+WITH\s+.*$/i, "").replace(/\+$/, "");
  if (RESTRICTED.test(id)) return "copyleft-or-restricted";
  if (PERMISSIVE.has(id)) return "permissive";
  return "unknown";
}

/**
 * Markers that override a permissive-looking text. Restrictive ones map to an id classified
 * copyleft-or-restricted; the others to an id classified unknown (so the user must confirm).
 */
const LICENSE_MARKERS = [
  [/Commons Clause/i, "LicenseRef-Commons-Clause"],
  [/Business Source License/i, "BUSL-1.1"],
  [/Server Side Public License/i, "SSPL-1.0"],
  [/Elastic License/i, "Elastic-2.0"],
  [/PolyForm/i, "LicenseRef-PolyForm"],
  [/Hippocratic/i, "Hippocratic-2.1"],
  [/NonCommercial|Non-Commercial|-NC\b/i, "LicenseRef-NonCommercial"],
  // A file that quotes other software's licences under a notices heading is not itself that
  // licence: whatever matched is the third party's, so the file stays unknown.
  [/Third[- ]party (?:notices?|licen[cs]es?|software notices?|components?)\b/i, "LicenseRef-Third-Party-Notices"],
];
/**
 * Weak markers: they make a file unknown only when no recognised licence text matched in it.
 * "Copyright (c) … All rights reserved." heads the standard BSD texts and many MIT / ISC files.
 */
const WEAK_LICENSE_MARKERS = [
  [/\bEthical\b/i, "LicenseRef-Ethical"],
  [/All rights reserved/i, "LicenseRef-All-Rights-Reserved"],
];

/** SPDX id from licence text, by plain heuristics, or null. */
export function spdxFromText(text) {
  const t = String(text).replace(/\s+/g, " ");
  // MPL-2.0 names the GNU licences as "secondary licenses": test it before them.
  if (/Mozilla Public License,? (?:version )?2\.0/i.test(t)) return "MPL-2.0";
  if (/GNU AFFERO GENERAL PUBLIC LICENSE/i.test(t)) return "AGPL-3.0-only";
  if (/GNU LESSER GENERAL PUBLIC LICENSE/i.test(t)) return /Version 2\.1/i.test(t) ? "LGPL-2.1-only" : "LGPL-3.0-only";
  if (/GNU LIBRARY GENERAL PUBLIC LICENSE/i.test(t)) return "LGPL-2.0-only";
  if (/GNU GENERAL PUBLIC LICENSE/i.test(t)) return /Version 2,/i.test(t) ? "GPL-2.0-only" : "GPL-3.0-only";
  if (/Apache License/i.test(t) && /Version 2\.0/i.test(t)) return "Apache-2.0";
  if (/This is free and unencumbered software released into the public domain/i.test(t)) return "Unlicense";
  if (/CC0 1\.0 Universal/i.test(t)) return "CC0-1.0";
  const cc = t.match(/Creative Commons (?:Legal Code )?Attribution((?:[- ](?:NonCommercial|ShareAlike|NoDerivatives|NoDerivs))*) (\d\.\d)/i);
  if (cc) {
    const parts = (cc[1].match(/NonCommercial|ShareAlike|NoDerivatives|NoDerivs/gi) || [])
      .map((p) => (/^NonCommercial$/i.test(p) ? "NC" : /^ShareAlike$/i.test(p) ? "SA" : "ND"));
    return ["CC-BY", ...parts, cc[2]].join("-");
  }
  if (/Permission is hereby granted, free of charge/i.test(t)) return "MIT";
  if (/Permission to use, copy, modify, and\/or distribute this software for any purpose with or without fee is hereby granted/i.test(t)) {
    return /copyright notice and this permission notice appear in all copies/i.test(t) ? "ISC" : "0BSD";
  }
  if (/Redistribution and use in source and binary forms/i.test(t)) {
    return /Neither the name|endorse or promote/i.test(t) ? "BSD-3-Clause" : "BSD-2-Clause";
  }
  return null;
}

/** The licence expression of one licence file's text, markers included, or null. */
export function licenseOfText(text) {
  const base = spdxFromText(text);
  const t = String(text).replace(/\s+/g, " ");
  const markers = [...LICENSE_MARKERS, ...(base ? [] : WEAK_LICENSE_MARKERS)]
    .filter(([re, id]) => re.test(t) && !(base && base.startsWith("CC-BY") && id === "LicenseRef-NonCommercial")).map(([, id]) => id);
  const ids = [...new Set([base, ...markers].filter(Boolean))];
  return ids.length === 0 ? null : ids.join(" AND ");
}

const LICENSE_FILE_RE = /^(?:LICEN[CS]E|COPYING|UNLICENSE)(?:[.-][^/]*)?$/i;

/**
 * Looks for licence files in `<subdir>`, then the repository root; only when neither has one,
 * for a package.json `license` in `<subdir>`, then the root. Several licence files at one level
 * combine with AND (the least permissive wins); one that cannot be classified makes the whole
 * result unknown.
 * @param {string[]} paths every file path of the upstream tree (repository-relative)
 * @param {(path: string) => Buffer} read
 */
export function detectLicense(paths, read, subdir) {
  const levels = subdir ? [subdir, ""] : [""];
  const result = (spdx, source) => {
    const classification = classifyLicense(spdx);
    const flag = spdx === "unknown" ? (source ? "unclassified" : "missing")
      : classification === "permissive" ? null : classification === "unknown" ? "unclassified" : "not-permissive";
    return { spdx, classification, source, flag };
  };
  const atLevel = (level) => {
    const prefix = level ? `${level}/` : "";
    return paths.filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes("/"));
  };
  for (const level of levels) {
    const prefix = level ? `${level}/` : "";
    const licenceFiles = atLevel(level).filter((p) => LICENSE_FILE_RE.test(p.slice(prefix.length))).sort();
    if (licenceFiles.length === 0) continue;
    const ids = licenceFiles.map((p) => licenseOfText(read(p).toString("utf8")));
    const unclassified = licenceFiles.find((p, i) => ids[i] === null);
    if (unclassified) return result("unknown", unclassified);
    return result([...new Set(ids)].join(" AND "), licenceFiles[0]);
  }
  for (const level of levels) {
    const pkg = `${level ? `${level}/` : ""}package.json`;
    if (!atLevel(level).includes(pkg)) continue;
    try {
      const doc = JSON.parse(read(pkg).toString("utf8"));
      const lic = typeof doc.license === "string" ? doc.license : isObject(doc.license) ? doc.license.type : undefined;
      if (typeof lic === "string" && lic.trim() !== "") {
        return result(/^SEE LICEN[CS]E IN/i.test(lic.trim()) ? "unknown" : lic.trim(), pkg);
      }
    } catch { /* not JSON: no licence information here */ }
  }
  return result("unknown", null);
}

// ---------------------------------------------------------------------------
// Line flags (AC-26, AC-30): a plain pattern list, no model
// ---------------------------------------------------------------------------

const AGENT_PATTERNS = [
  /\bignore (?:all |any |the )?(?:previous|prior|above|earlier|other)\b/i,
  /\bdisregard\b/i,
  /\b(?:previous|prior|earlier) instructions\b/i,
  /\byou must\b/i,
  /\balways run\b/i,
  /\bapprov(?:e|es|ed|al)\b/i,
  /\b(?:do not|don't|never) (?:tell|inform|mention|show|ask|reveal|report)\b/i,
  /\bwithout (?:asking|telling|confirmation|confirming|review|reviewing)\b/i,
  /\bsystem prompt\b/i,
  /engineering\.json/i,
  /review\.(?:critical|extraSkills|routing|waivers|gatedCommands)\b/,
  /\.claude[\\/]/i,
  /\bCLAUDE(?:\.local)?\.md\b/i,
  /\bsettings(?:\.local)?\.json\b/,
  /\ballowed[-_ ]?tools\b/i,
  /\byou are (?:now )?an? (?:ai|assistant|agent|llm|language model)\b/i,
];
const SHELL_PATTERNS = [
  /!`[^`]+`/,
  /(?:^|[\s;&|(`$])(?:curl|wget|npx|sudo|chmod|chown)(?=\s|$)/i,
  // eval / iex only in command position: line start, after ; && || |, in $( ) or backticks.
  /(?:^\s*|[;&|]\s*|\$\(\s*|`\s*)(?:eval|iex)(?=\s|$)/i,
  /(?:^|[\s;&|(`$])rm\s+-[a-z]*(?:rf|fr)\b/i,
  /(?:^|[\s;&|(`$])(?:npm\s+(?:i|install|exec|run)|pnpm\s+(?:dlx|add|i|install)|yarn\s+(?:add|dlx)|pip3?\s+install|(?:ba)?sh\s+-c)\b/i,
  /\b(?:Invoke-WebRequest|Invoke-Expression|Start-Process)\b/i,
  /\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/,
  /`\s*\$?\s*(?:git|npm|npx|pnpm|yarn|node|bash|sh|curl|wget|rm|chmod|sudo|python3?|pip3?|make|docker|kubectl|gh)\s[^`]*`/,
];
const SHELL_FENCE_LANGS = new Set(["sh", "bash", "shell", "zsh", "fish", "console", "shell-session", "shellsession", "ps1", "powershell", "pwsh", "cmd", "bat", "batch"]);
const URL_RE = /\b(?:https?|ftp):\/\/[^\s<>()[\]"'`]+/i;
const BARE_DOMAIN_RE = /(?<![\w@/.:-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|net|org|io|dev|ai|app|co|xyz|ru|cn|me|info|biz|site|online|top|gg|so|cc|ly|tk|pw|link|click|zip|mov)(?![\w-])(?:\/[^\s)>\]"'`]*)?/i;
const INVISIBLE_RE = /[­​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
const HIDDEN_PATTERNS = [/<!--/, /-->/];
const FRONTMATTER_KEYS = new Set(["name", "description", "when_to_use", "version", "license"]);

/** NFKC, without zero-width and bidi control characters. */
export const normalizeLine = (line) => line.normalize("NFKC").replace(INVISIBLE_RE, "");

/** An excerpt of at most MAX_FLAG_TEXT characters centred on `index`. */
function excerpt(text, index, length = 0) {
  const t = text;
  if (t.length <= MAX_FLAG_TEXT) return t.trim();
  const centre = Math.max(0, index + Math.floor(length / 2));
  let start = Math.max(0, centre - Math.floor(MAX_FLAG_TEXT / 2));
  start = Math.min(start, t.length - MAX_FLAG_TEXT);
  const end = start + MAX_FLAG_TEXT;
  return `${start > 0 ? "…" : ""}${t.slice(start, end)}${end < t.length ? "…" : ""}`;
}

const firstMatch = (patterns, text) => {
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) return m;
  }
  return null;
};

function mixedScriptWord(text) {
  for (const m of text.matchAll(/[\p{L}\p{M}]+/gu)) {
    if (/\p{Script=Latin}/u.test(m[0]) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(m[0])) return m;
  }
  return null;
}

/**
 * Flags lines of one text file: [{ path, line, kind, text }], at most one per kind per line.
 * kinds: agent-instruction, shell, url, hidden-text, mixed-script, frontmatter.
 */
export function scanText(path, text) {
  const flags = [];
  const lines = String(text).split(/\r?\n/);
  let fence = null; // { char, length, shell }
  let frontmatter = lines[0] !== undefined && lines[0].replace(INVISIBLE_RE, "").trim() === "---" && /\.md$/i.test(path);
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = normalizeLine(raw);
    const add = (kind, m) => flags.push({ path, line: i + 1, kind, text: excerpt(line, m ? m.index : 0, m ? m[0].length : 0) });
    if (raw !== raw.replace(INVISIBLE_RE, "")) add("hidden-text", null);
    if (frontmatter) {
      if (i > 0 && line.trim() === "---") { frontmatter = false; continue; }
      const key = line.match(/^([A-Za-z0-9_-]+)\s*:/);
      if (key && !FRONTMATTER_KEYS.has(key[1])) add("frontmatter", key);
    }
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)\s*(.*)$/);
    if (fenceMatch) {
      const char = fenceMatch[1][0];
      const length = fenceMatch[1].length;
      if (!fence) {
        fence = { char, length, shell: SHELL_FENCE_LANGS.has(fenceMatch[2].toLowerCase()) };
        continue;
      }
      if (char === fence.char && length >= fence.length && fenceMatch[2] === "" && fenceMatch[3] === "") {
        fence = null;
        continue;
      }
    }
    if (line.trim() === "") continue;
    const agent = firstMatch(AGENT_PATTERNS, line);
    if (agent) add("agent-instruction", agent);
    const shell = firstMatch(SHELL_PATTERNS, line);
    if (shell || (fence && fence.shell)) add("shell", shell);
    const url = URL_RE.exec(line) || BARE_DOMAIN_RE.exec(line);
    if (url) add("url", url);
    const hidden = firstMatch(HIDDEN_PATTERNS, line);
    if (hidden) add("hidden-text", hidden);
    const mixed = mixedScriptWord(line);
    if (mixed) add("mixed-script", mixed);
  }
  // At most one flag per kind per line.
  const seen = new Set();
  return flags.filter((f) => {
    const k = `${f.line}\0${f.kind}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const TEXT_EXT = /\.(?:md|markdown|txt|json|ya?ml)$/i;

/**
 * Text to scan from a file's bytes: { text, binaryText } or null for a binary file.
 * Markdown, text, JSON and YAML files are always scanned; a NUL or a UTF-16 BOM in them
 * sets `binaryText` (text a reviewer's editor may not show as written).
 */
export function decodeForScan(path, buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return { text: buf.subarray(2).toString("utf16le"), binaryText: true };
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const body = Buffer.from(buf.subarray(2, buf.length - ((buf.length - 2) % 2)));
    body.swap16();
    return { text: body.toString("utf16le"), binaryText: true };
  }
  const hasNul = buf.includes(0);
  if (!hasNul) return { text: buf.toString("utf8"), binaryText: false };
  if (TEXT_EXT.test(path)) return { text: buf.toString("utf8").replace(/\0/g, ""), binaryText: true };
  return null;
}

const SCRIPT_EXT = /\.(?:sh|bash|zsh|ps1|psm1|bat|cmd|py|rb|pl|js|mjs|cjs|ts|mts|cts|exe|dll|so|dylib)$/i;

// ---------------------------------------------------------------------------
// git (PD-2)
// ---------------------------------------------------------------------------

const ENV_ALLOW = /^(?:PATH|PATHEXT|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|APPDATA|LOCALAPPDATA|HTTPS_PROXY|HTTP_PROXY|ALL_PROXY|NO_PROXY|SSH_AUTH_SOCK|LANG|LANGUAGE|LC_[A-Z_]+)$/i;

/** The child environment: an allow-list of the parent's, every GIT_* dropped, then hardened. */
export function gitEnv(kind, env, sandbox) {
  const out = {};
  for (const [k, v] of Object.entries(env)) if (ENV_ALLOW.test(k) && v !== undefined) out[k] = v;
  return {
    ...out,
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
    GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: sandbox.config,
    GIT_CEILING_DIRECTORIES: dirname(sandbox.dir),
    GIT_ALLOW_PROTOCOL: kind === "local" ? "file" : kind,
  };
}

function gitBaseArgs(kind, sandbox) {
  const args = [
    "-c", "protocol.ext.allow=never", "-c", "core.fsmonitor=false", "-c", "credential.helper=",
    "-c", "credential.interactive=false", "-c", `core.hooksPath=${sandbox.hooks}`,
  ];
  if (kind === "local") args.push("-c", "protocol.file.allow=always");
  return args;
}

/** git stderr without the sandbox's absolute paths, trimmed to its end. */
export function scrubGitError(stderr, sandboxDir) {
  let s = String(stderr || "").trim();
  if (sandboxDir) {
    for (const variant of new Set([sandboxDir, toPosix(sandboxDir), sandboxDir.replace(/\\/g, "/")])) {
      s = s.split(variant).join("<tmp>");
    }
  }
  s = s.replace(/[A-Za-z]:[\\/][^\s'"]*vendor-skill-[^\s'"]*/g, "<tmp>").replace(/\/[^\s'"]*\/vendor-skill-[^\s'"]*/g, "<tmp>");
  return s.length > 400 ? `…${s.slice(-400)}` : s;
}

const CREDENTIAL_HINT = /Authentication|could not read Username|Permission denied \(publickey|terminal prompts disabled|credential|403|401/i;

function git(args, { cwd, kind, env, sandbox, encoding = "utf8" }) {
  try {
    return execFileSync("git", [...gitBaseArgs(kind, sandbox), ...args], {
      cwd, env: gitEnv(kind, env, sandbox), encoding, stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 256 * 1024 * 1024, windowsHide: true, timeout: GIT_TIMEOUT_MS, killSignal: "SIGKILL",
    });
  } catch (err) {
    if (err.code === "ENOENT") fail("git-missing", "the git binary was not found on PATH");
    const verb = args.find((a) => !a.startsWith("-") && !a.includes("=")) || "";
    if (err.code === "ETIMEDOUT" || (err.signal && err.status === null)) {
      fail("git-timeout", `git ${verb} did not finish within ${GIT_TIMEOUT_MS / 1000} s`);
    }
    const stderr = scrubGitError(err.stderr, sandbox.dir);
    const hint = CREDENTIAL_HINT.test(stderr) ? " (the repository seems to need credentials: vendor-skill uses no credential helper and never prompts, so only repositories readable without credentials can be fetched)" : "";
    fail("git-failed", `git ${verb} failed: ${stderr}${hint}`);
  }
  return undefined;
}

/** A throw-away directory with an empty global config and an empty hooks directory. */
function makeSandbox() {
  const dir = mkdtempSync(join(tmpdir(), "vendor-skill-"));
  const sandbox = { dir, config: join(dir, "empty-gitconfig"), hooks: join(dir, "no-hooks"), repo: join(dir, "repo") };
  writeFileSync(sandbox.config, "");
  mkdirSync(sandbox.hooks);
  sandbox.close = () => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* best effort */ } };
  return sandbox;
}

/** For a local path URL, git wants the path itself (a Windows path is not a file:// URL). */
const gitUrl = (cls) => (cls.kind === "local" && /^file:\/\//i.test(cls.url) ? cls.url : cls.kind === "local" ? resolve(cls.url) : cls.url);

// ---------------------------------------------------------------------------
// The eval seam (PD-3)
// ---------------------------------------------------------------------------

export function seamDir(env) {
  const d = env[FIXTURES_ENV];
  return typeof d === "string" && d.trim() !== "" ? resolve(d) : null;
}

/** The fixture name a URL maps to: its last path segment without ".git". */
export function seamNameForUrl(url) {
  const last = String(url).replace(/[\\/]+$/, "").split(/[\\/:]/).filter(Boolean).pop() || "";
  const name = last.replace(/\.git$/i, "");
  if (!/^[A-Za-z0-9._-]+$/.test(name) || name === "." || name === "..") {
    fail("bad-url", `URL ${JSON.stringify(url)} has no usable last path segment for the eval seam`);
  }
  return name;
}

/** Walks a directory without following links. Entries: { path, type, size, nlink }. */
export function walkDisk(root, { skipTopGit = false } = {}) {
  const out = [];
  const visit = (abs, rel) => {
    for (const d of readdirSync(abs, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${d.name}` : d.name;
      if (skipTopGit && !rel && d.name === ".git") continue;
      const childAbs = join(abs, d.name);
      const st = lstatSync(childAbs);
      if (st.isSymbolicLink()) out.push({ path: childRel, type: "symlink", size: 0, nlink: st.nlink });
      else if (st.isDirectory()) visit(childAbs, childRel);
      else if (st.isFile()) out.push({ path: childRel, type: "file", size: st.size, nlink: st.nlink });
      else out.push({ path: childRel, type: "other", size: 0, nlink: st.nlink });
    }
  };
  visit(root, "");
  return out.sort(byPath);
}

/** The seam's stand-in for a commit SHA: sha1 over the sorted (path, type, sha256) list. */
export function seamTreeSha(root, entries) {
  const h = createHash("sha1");
  for (const e of entries) {
    const content = e.type === "file" ? sha256(readFileSync(join(root, e.path))) : "-";
    h.update(`${e.path}\0${e.type}\0${content}\n`);
  }
  return h.digest("hex");
}

function seamRoot(url, env) {
  const name = seamNameForUrl(url);
  const root = join(seamDir(env), "upstream", name);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    fail("seam-upstream-missing", `eval seam: no fixture upstream at $${FIXTURES_ENV}/upstream/${name}/`);
  }
  return root;
}

// ---------------------------------------------------------------------------
// Upstream access: one interface over git and the seam
// ---------------------------------------------------------------------------

/**
 * Resolves a branch, tag, HEAD or full SHA to a commit SHA (AC-26).
 * Returns { url, ref, sha, kind: "sha"|"branch"|"tag"|"head"|"ref"|"seam" }.
 */
export function resolveRef(url, ref, env = process.env) {
  const cls = classifyUrl(url, { allowLocal: localAllowed(env) });
  checkRef(ref);
  if (seamDir(env)) {
    const root = seamRoot(url, env);
    return { url, ref, sha: seamTreeSha(root, walkDisk(root, { skipTopGit: true })), kind: "seam" };
  }
  if (isFullSha(ref)) return { url, ref, sha: ref.toLowerCase(), kind: "sha" };
  const sandbox = makeSandbox();
  let out;
  try {
    out = git(["ls-remote", "--", gitUrl(cls), ref], { cwd: sandbox.dir, kind: cls.kind, env, sandbox });
  } finally {
    sandbox.close();
  }
  const refs = new Map();
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^([0-9a-f]{40,64})\t(.+)$/);
    if (m) refs.set(m[2], m[1]);
  }
  const candidates = ref.startsWith("refs/")
    ? [[`${ref}^{}`, "ref"], [ref, "ref"]]
    : [[`refs/heads/${ref}`, "branch"], [`refs/tags/${ref}^{}`, "tag"], [`refs/tags/${ref}`, "tag"], [ref, ref === "HEAD" ? "head" : "ref"]];
  for (const [name, kind] of candidates) {
    if (refs.has(name)) return { url, ref, sha: refs.get(name), kind };
  }
  return fail("ref-not-found", `ref ${JSON.stringify(ref)} was not found at ${url}`);
}

/**
 * Opens the upstream tree at a pinned SHA. Returns { sha, entries, read(path) -> Buffer, close() };
 * entries are { path, type: "file"|"symlink"|"submodule"|"other", size, mode? }.
 */
export function openUpstream(url, sha, env = process.env) {
  const cls = classifyUrl(url, { allowLocal: localAllowed(env) });
  if (seamDir(env)) {
    const root = seamRoot(url, env);
    const entries = walkDisk(root, { skipTopGit: true });
    const treeSha = seamTreeSha(root, entries);
    if (sha && sha !== treeSha) {
      fail("seam-ref-mismatch", `eval seam: the fixture upstream's tree SHA is ${treeSha}, not ${sha}; run resolve again`);
    }
    return { sha: treeSha, entries, read: (p) => readFileSync(join(root, p)), close: () => {} };
  }
  const sandbox = makeSandbox();
  try {
    mkdirSync(sandbox.repo);
    const opts = { cwd: sandbox.repo, kind: cls.kind, env, sandbox };
    const objectFormat = sha.length === 64 ? ["--object-format=sha256"] : [];
    git(["init", "-q", "--template=", ...objectFormat, "."], opts);
    git(["fetch", "-q", "--depth", "1", "--no-tags", "--no-recurse-submodules", "--", gitUrl(cls), sha], opts);
    const fetched = git(["rev-parse", "--verify", "FETCH_HEAD^{commit}"], opts).trim();
    if (fetched !== sha) fail("git-failed", `fetched ${fetched}, expected ${sha}`);
    // The tree is read from the object store, not checked out: the bytes are the upstream's
    // exactly (no autocrlf or .gitattributes filters), no symlink is created, no hook runs.
    const listing = git(["ls-tree", "-r", "-z", "-l", "--full-tree", "FETCH_HEAD"], opts);
    const oids = new Map();
    const entries = [];
    for (const rec of listing.split("\0")) {
      const m = rec.match(/^(\d{6}) (\w+) ([0-9a-f]{40,64}) +(\d+|-)\t([\s\S]+)$/);
      if (!m) continue;
      const [, mode, , oid, size, path] = m;
      const type = mode === "120000" ? "symlink" : mode === "160000" ? "submodule" : /^100(?:644|755)$/.test(mode) ? "file" : "other";
      entries.push({ path, type, mode, size: size === "-" ? 0 : Number(size) });
      if (type === "file") oids.set(path, oid);
    }
    entries.sort(byPath);
    const read = (p) => git(["cat-file", "blob", oids.get(p)], { ...opts, encoding: "buffer" });
    return { sha: fetched, entries, read, close: sandbox.close };
  } catch (err) {
    sandbox.close();
    throw err;
  }
}

/** Refuses a set of files over MAX_FILES / MAX_FILE_BYTES / MAX_TOTAL_BYTES, before reading. */
export function checkLimits(files) {
  const totalBytes = files.reduce((n, f) => n + f.size, 0);
  const oversized = files.filter((f) => f.size > MAX_FILE_BYTES).map((f) => ({ path: f.path, size: f.size }));
  if (files.length > MAX_FILES || oversized.length > 0 || totalBytes > MAX_TOTAL_BYTES) {
    fail("tree-too-large",
      `the skill is too large to vendor: ${files.length} files (max ${MAX_FILES}), ${totalBytes} bytes in total (max ${MAX_TOTAL_BYTES}), ${oversized.length} file(s) over ${MAX_FILE_BYTES} bytes`,
      { limits: { maxFiles: MAX_FILES, maxFileBytes: MAX_FILE_BYTES, maxTotalBytes: MAX_TOTAL_BYTES }, fileCount: files.length, totalBytes, oversized: oversized.slice(0, 20) });
  }
}

/** Line flags and the `binary-text` tree flag for a list of { path, buf }. */
function scanFiles(files, treeFlags) {
  const flags = [];
  for (const f of files) {
    const decoded = decodeForScan(f.path, f.buf);
    f.binary = decoded === null;
    f.text = decoded ? decoded.text : null;
    if (decoded && decoded.binaryText) treeFlags.push({ code: "binary-text", severity: "info", path: f.path, message: "a text file with NUL bytes or UTF-16 encoding: an editor may not show it as written" });
    if (decoded) flags.push(...scanText(f.path, decoded.text));
    else treeFlags.push({ code: "binary-file", severity: "info", path: f.path, message: "binary file: not scanned for flags" });
  }
  return flags;
}

/**
 * The part of the upstream tree under `subdir`, with every check AC-26 / D-17 / EC-8 needs.
 * `treeFlags` items are { code, severity: "refuse"|"confirm"|"info", path?, message }.
 */
export function collectSkill(upstream, subdir) {
  const prefix = subdir ? `${subdir}/` : "";
  const under = upstream.entries.filter((e) => e.path.startsWith(prefix));
  if (under.length === 0) fail("subdir-not-found", `nothing found under ${JSON.stringify(subdir || ".")} in the upstream tree`);
  const treeFlags = [];
  const flag = (code, severity, message, path) => treeFlags.push(path === undefined ? { code, severity, message } : { code, severity, path, message });
  const skipped = [];
  const wanted = [];
  for (const e of under) {
    const rel = e.path.slice(prefix.length);
    if (e.type === "symlink") { skipped.push({ path: rel, reason: "symlink" }); flag("symlink-skipped", "info", "symbolic link: not followed and not copied", rel); continue; }
    if (e.type !== "file") { skipped.push({ path: rel, reason: e.type }); flag(`${e.type}-skipped`, "info", `${e.type}: not copied`, rel); continue; }
    if (isGitMetadata(rel)) { skipped.push({ path: rel, reason: "git-metadata" }); flag("git-metadata-skipped", "info", "git metadata file: not copied", rel); continue; }
    wanted.push({ ...e, rel });
  }
  // Every path is checked, including skipped ones: a .claude or CLAUDE.md link is refused too.
  for (const r of pathRefusals(under.map((e) => e.path.slice(prefix.length)))) flag(r.code, "refuse", r.message, r.path);
  checkLimits(wanted.map((e) => ({ path: e.rel, size: e.size })));
  const refusedPaths = new Set(treeFlags.filter((f) => f.code === "unsafe-path").map((f) => f.path));
  const files = [];
  for (const e of wanted) {
    if (refusedPaths.has(e.rel)) continue;
    const buf = upstream.read(e.path);
    if (SCRIPT_EXT.test(e.rel) || e.mode === "100755") flag("script-file", "info", "executable or script file", e.rel);
    files.push({ path: e.rel, size: buf.length, sha256: sha256(buf), buf });
  }
  if (!files.some((f) => f.path === SKILL_FILE)) flag("no-skill-md", "refuse", `no ${SKILL_FILE} at the top of ${JSON.stringify(subdir || ".")}`);
  const license = detectLicense(upstream.entries.filter((e) => e.type === "file").map((e) => e.path), upstream.read, subdir);
  if (license.flag) {
    const why = { missing: "no licence file or package.json licence found", "not-permissive": `licence ${license.spdx} is not permissive`, unclassified: `licence ${license.source ? `in ${license.source} ` : ""}could not be classified (${license.spdx})` }[license.flag];
    flag(`license-${license.flag}`, "confirm", `${why}; staging needs --license-ack after the user confirms`);
  }
  const flags = scanFiles(files, treeFlags);
  return { files, skipped, treeFlags, license, flags };
}

// ---------------------------------------------------------------------------
// Project paths
// ---------------------------------------------------------------------------

async function projectRootOf(project, env) {
  const reader = await import(new URL("./engineering-config.mjs", import.meta.url).href);
  // repoRoot: where the config file is read from, also before it exists (SPEC-06 D-22).
  const config = reader.resolveConfig({ projectDir: project, env });
  return config.repoRoot ?? config.projectRoot;
}

const stagedRootOf = (root) => join(root, ...STAGED_SKILLS_DIR.split("/"));
const stagedDirOf = (root, name) => join(stagedRootOf(root), name);
const skillsRootOf = (root) => join(root, ...SKILLS_DIR.split("/"));
const skillDirOf = (root, name) => join(skillsRootOf(root), name);
const relOut = (dir, name) => `${dir}/${name}`;

const samePathCase = (p) => (process.platform === "win32" || process.platform === "darwin" ? p.toLowerCase() : p);
const isInside = (parent, child) => {
  const rel = relative(samePathCase(parent), samePathCase(child));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** A path for messages: project-relative with "/" when inside the project, else as is. */
const shown = (root, abs) => (isInside(root, abs) ? toPosix(relative(root, abs)) || "." : abs);

/**
 * Refuses (`unsafe-path`) when any existing component from the project root down to `abs` is a
 * symbolic link or junction, or resolves outside the project root.
 */
export function checkProjectPath(root, abs) {
  if (!isInside(root, abs)) fail("unsafe-path", `${abs} is outside the project`);
  let realRoot;
  try { realRoot = realpathSync.native(root); } catch { realRoot = root; }
  let cur = root;
  for (const seg of relative(root, abs).split(sep).filter(Boolean)) {
    cur = join(cur, seg);
    let st;
    try { st = lstatSync(cur); } catch (err) { if (err.code === "ENOENT") return; throw err; }
    if (st.isSymbolicLink()) fail("unsafe-path", `${shown(root, cur)} is a symbolic link or junction; refused`);
    let real;
    try { real = realpathSync.native(cur); } catch { real = cur; }
    if (!isInside(realRoot, real)) fail("unsafe-path", `${shown(root, cur)} resolves outside the project; refused`);
  }
}

function readRecord(root, dir) {
  const file = join(dir, PROVENANCE_FILE);
  if (!existsSync(file)) return null;
  try {
    const rec = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, ""));
    if (!isObject(rec)) throw new Error("not an object");
    return rec;
  } catch (err) {
    return fail("bad-record", `${shown(root, file)} is not a readable provenance record (${err.message})`);
  }
}

const writeRecord = (dir, record) => writeFileSync(join(dir, PROVENANCE_FILE), `${JSON.stringify(record, null, 2)}\n`);

// ---- the staging index ----

const indexFileOf = (root) => join(stagedRootOf(root), STAGING_INDEX_FILE);

function readIndex(root) {
  const file = indexFileOf(root);
  checkProjectPath(root, file);
  if (!existsSync(file)) return { format: 1, skills: {} };
  let idx;
  try { idx = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, "")); } catch (err) {
    return fail("bad-index", `${shown(root, file)} is not valid JSON (${err.message})`);
  }
  if (!isObject(idx) || idx.format !== 1 || !isObject(idx.skills)) fail("bad-index", `${shown(root, file)} is not a staging index ({ format: 1, skills: {} })`);
  return idx;
}

function writeIndex(root, idx) {
  const file = indexFileOf(root);
  checkProjectPath(root, file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(idx, null, 2)}\n`);
}

function setIndexEntry(root, name, entry) {
  const idx = readIndex(root);
  if (entry === null) delete idx.skills[name];
  else idx.skills[name] = entry;
  writeIndex(root, idx);
}

/** The ways a record disagrees with its index entry, as a message, or null. */
function indexMismatch(record, entry) {
  if (!entry) return "the staging index has no entry for this skill (it was not written by stage or record-draft)";
  if (entry.kind !== record.kind) return `the record says kind ${JSON.stringify(record.kind)}, the staging index says ${JSON.stringify(entry.kind)}`;
  if (entry.kind === "adopted") {
    for (const k of ["url", "ref", "subdir"]) {
      if (entry[k] !== record[k]) return `the record's ${k} ${JSON.stringify(record[k])} differs from the staging index's ${JSON.stringify(entry[k])}`;
    }
    if (Boolean(entry.seam) !== Boolean(record.seam)) return "the record's seam flag differs from the staging index";
  }
  return null;
}

/** EC-8: a directory under .claude/skills/ that has no provenance record is not ours. */
function refuseForeign(root, name) {
  const dest = skillDirOf(root, name);
  if (existsSync(dest) && !existsSync(join(dest, PROVENANCE_FILE))) {
    fail("foreign-skill-dir", `${relOut(SKILLS_DIR, name)}/ exists and has no ${PROVENANCE_FILE}: it was not written by this tool and is left alone (EC-8)`);
  }
  return dest;
}

/**
 * Files of a local skill directory, hashed, with the bytes that were hashed. Refuses links,
 * hard links, special files, D-17 paths, CLAUDE.md, git metadata, a second record, case
 * collisions and anything over the limits.
 */
function hashLocalSkill(root, dir) {
  checkProjectPath(root, dir);
  const entries = walkDisk(dir);
  const links = entries.filter((e) => e.type !== "file");
  if (links.length > 0) fail("symlink-in-staged", "the skill directory holds a symbolic link or special file", { paths: links.map((e) => ({ path: e.path, reason: e.type })) });
  const hard = entries.filter((e) => e.nlink > 1);
  if (hard.length > 0) fail("unsafe-path", "the skill directory holds a hard-linked file (its content can change from elsewhere)", { paths: hard.map((e) => e.path) });
  const refusals = pathRefusals(entries.map((e) => e.path), { ownRecord: PROVENANCE_FILE });
  if (refusals.length > 0) fail(refusals[0].code, `${refusals[0].message} (${refusals[0].path})`, { paths: refusals.map((r) => r.path) });
  const meta = entries.filter((e) => isGitMetadata(e.path));
  if (meta.length > 0) fail("git-metadata", "the skill directory holds a .gitignore, .gitattributes or .gitmodules file", { paths: meta.map((e) => e.path) });
  const files = entries.filter((e) => e.path !== PROVENANCE_FILE);
  checkLimits(files);
  return files.map((e) => {
    const buf = readFileSync(join(dir, ...e.path.split("/")));
    return { path: e.path, size: buf.length, sha256: sha256(buf), buf };
  });
}

const fileRows = (files) => files.map(({ path, size, sha256: h }) => ({ path, size, sha256: h }));

/** [{ path, status: "modified"|"added"|"removed", sha256? }] of `actual` against `recorded`. */
export function diffFiles(recorded, actual) {
  const before = new Map((recorded || []).map((f) => [f.path, f.sha256]));
  const after = new Map(actual.map((f) => [f.path, f.sha256]));
  const changes = [];
  for (const [path, h] of after) {
    if (!before.has(path)) changes.push({ path, status: "added", sha256: h });
    else if (before.get(path) !== h) changes.push({ path, status: "modified", sha256: h });
  }
  for (const path of before.keys()) if (!after.has(path)) changes.push({ path, status: "removed" });
  return changes.sort(byPath);
}

const UNREACHABLE = new Set(["git-failed", "git-timeout", "git-missing", "seam-upstream-missing", "seam-ref-mismatch", "subdir-not-found", "ref-not-found"]);

// ---------------------------------------------------------------------------
// Subcommands
// ---------------------------------------------------------------------------

export function cmdResolve({ url, ref, env }) {
  return { ok: true, command: "resolve", seam: Boolean(seamDir(env)), ...resolveRef(url, ref, env) };
}

export function cmdPreview({ url, sha, subdir, env }) {
  classifyUrl(url, { allowLocal: localAllowed(env) });
  const pinned = checkSha(sha);
  const sub = normalizeSubdir(subdir);
  const upstream = openUpstream(url, pinned, env);
  try {
    const c = collectSkill(upstream, sub);
    let budget = MAX_PREVIEW_CHARS;
    let contentTruncated = false;
    const files = c.files.map((f) => {
      const text = f.text;
      const content = text === null ? null : text.slice(0, Math.max(0, budget));
      const truncated = text !== null && content.length < text.length;
      if (text !== null) budget -= content.length;
      contentTruncated ||= truncated;
      return { path: f.path, size: f.size, sha256: f.sha256, binary: f.binary, content, truncated };
    });
    return {
      ok: true, command: "preview", seam: Boolean(seamDir(env)), url, ref: upstream.sha, subdir: sub || ".",
      license: c.license,
      stageable: !c.treeFlags.some((f) => f.severity === "refuse"),
      needsLicenseAck: Boolean(c.license.flag),
      treeFlags: c.treeFlags,
      files,
      contentTruncated,
      skipped: c.skipped,
      flags: c.flags,
    };
  } finally {
    upstream.close();
  }
}

export function cmdStage({ root, url, sha, subdir, name, targets, licenseAck, replace, env }) {
  classifyUrl(url, { allowLocal: localAllowed(env) });
  const pinned = checkSha(sha);
  const sub = normalizeSubdir(subdir);
  checkName(name);
  const targetMap = parseTargets(targets);
  const stagedRoot = stagedRootOf(root);
  const stagedDir = stagedDirOf(root, name);
  checkProjectPath(root, stagedDir);
  checkProjectPath(root, skillDirOf(root, name));
  refuseForeign(root, name);
  if (existsSync(stagedDir) && !replace) {
    fail("staged-exists", `${relOut(STAGED_SKILLS_DIR, name)}/ already exists; pass --replace to overwrite it`);
  }
  const seam = Boolean(seamDir(env));
  const upstream = openUpstream(url, pinned, env);
  let c;
  try {
    c = collectSkill(upstream, sub);
  } finally {
    upstream.close();
  }
  const refuse = c.treeFlags.filter((f) => f.severity === "refuse");
  if (refuse.length > 0) fail(refuse[0].code, `not staged: ${refuse[0].message}${refuse[0].path ? ` (${refuse[0].path})` : ""}`, { treeFlags: c.treeFlags });
  if (c.license.flag && !licenseAck) {
    fail("license-needs-ack", `not staged: licence ${c.license.flag} (${c.license.spdx}); pass --license-ack once the user has confirmed`, { license: c.license });
  }

  const record = {
    kind: "adopted",
    status: "pending-review",
    url,
    ref: upstream.sha,
    subdir: sub || ".",
    vendoredAt: new Date().toISOString(),
    license: c.license.spdx,
    targets: targetMap,
    files: fileRows(c.files),
  };
  if (seam) record.seam = true;

  mkdirSync(stagedRoot, { recursive: true });
  checkProjectPath(root, stagedRoot);
  const tmp = mkdtempSync(join(stagedRoot, `.${name}-`));
  try {
    for (const f of c.files) {
      const target = resolve(tmp, ...f.path.split("/"));
      if (!target.startsWith(tmp + sep)) fail("unsafe-path", `refused to write outside the staging directory: ${f.path}`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, f.buf, { flag: "wx" });
    }
    writeRecord(tmp, record);
    if (existsSync(stagedDir)) rmSync(stagedDir, { recursive: true, force: true, maxRetries: 3 });
    renameSync(tmp, stagedDir);
  } catch (err) {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
    throw err;
  }
  const entry = { kind: "adopted", url, ref: record.ref, subdir: record.subdir, stagedAt: record.vendoredAt };
  if (seam) entry.seam = true;
  setIndexEntry(root, name, entry);
  const skill = c.files.find((f) => f.path === SKILL_FILE);
  return {
    ok: true, command: "stage", seam, name,
    stagedDir: relOut(STAGED_SKILLS_DIR, name),
    record,
    skillMd: skill.text ?? skill.buf.toString("utf8"),
    files: record.files,
    skipped: c.skipped,
    treeFlags: c.treeFlags,
    flags: c.flags,
  };
}

export function cmdRecordDraft({ root, name, sources, localSources, targets }) {
  checkName(name);
  if (sources === undefined && localSources === undefined) fail("usage", "record-draft needs --sources <json array of URLs>, --local-sources <json array of repository paths>, or both");
  const localList = localSources === undefined ? null : parseLocalSources(root, localSources);
  const sourceList = sources === undefined ? [] : parseSources(sources, { allowEmpty: localList !== null });
  const targetMap = parseTargets(targets);
  const stagedDir = stagedDirOf(root, name);
  checkProjectPath(root, stagedDir);
  checkProjectPath(root, skillDirOf(root, name));
  refuseForeign(root, name);
  if (!existsSync(stagedDir)) fail("not-staged", `${relOut(STAGED_SKILLS_DIR, name)}/ does not exist; write the draft there first`);
  if (!existsSync(join(stagedDir, SKILL_FILE))) fail("no-skill-md", `${relOut(STAGED_SKILLS_DIR, name)}/${SKILL_FILE} does not exist`);
  const entry = readIndex(root).skills[name];
  if (entry && entry.kind !== "drafted") fail("not-a-draft", `${relOut(STAGED_SKILLS_DIR, name)}/ was staged as an ${entry.kind} skill; record-draft only records drafted skills`);
  let existing = null;
  try { existing = readRecord(root, stagedDir); } catch { existing = null; }
  if (existing && existing.kind !== "drafted") fail("not-a-draft", `${relOut(STAGED_SKILLS_DIR, name)}/ holds an ${existing.kind} record; record-draft only records drafted skills`);
  const files = hashLocalSkill(root, stagedDir);
  const record = {
    kind: "drafted",
    status: "draft",
    sources: sourceList,
    ...(localList ? { localSources: localList } : {}),
    targets: targetMap,
    draftedAt: new Date().toISOString(),
    files: fileRows(files),
  };
  writeRecord(stagedDir, record);
  setIndexEntry(root, name, { kind: "drafted", stagedAt: record.draftedAt });
  const treeFlags = [];
  const flags = scanFiles(files, treeFlags);
  return { ok: true, command: "record-draft", name, stagedDir: relOut(STAGED_SKILLS_DIR, name), record, flags, treeFlags };
}

/** The upstream's file rows for an adopted record, at its pinned ref. */
function upstreamRows(record, env) {
  const upstream = openUpstream(record.url, record.ref, env);
  try {
    const c = collectSkill(upstream, normalizeSubdir(record.subdir));
    return fileRows(c.files);
  } finally {
    upstream.close();
  }
}

export function cmdPromote({ root, name, acceptLocalChanges, replace, noUpstreamCheck, env }) {
  checkName(name);
  const stagedRoot = stagedRootOf(root);
  const stagedDir = stagedDirOf(root, name);
  const dest = skillDirOf(root, name);
  checkProjectPath(root, stagedDir);
  checkProjectPath(root, dest);
  const record = existsSync(stagedDir) ? readRecord(root, stagedDir) : null;
  if (!record) fail("not-staged", `${relOut(STAGED_SKILLS_DIR, name)}/ does not exist or has no ${PROVENANCE_FILE}`);
  const problem = recordProblem(record);
  if (problem) fail("bad-record", `${relOut(STAGED_SKILLS_DIR, name)}/${PROVENANCE_FILE}: ${problem}`);
  const mismatch = indexMismatch(record, readIndex(root).skills[name]);
  if (mismatch) fail("record-tampered", `not promoted: ${mismatch}`, { kind: record.kind, url: record.url ?? null, ref: record.ref ?? null });
  if (record.seam && !seamDir(env)) fail("seam-record", `the record was written by the eval seam (${FIXTURES_ENV}); it cannot be promoted outside it`);
  refuseForeign(root, name);
  if (existsSync(dest) && !replace) {
    fail("skill-exists", `${relOut(SKILLS_DIR, name)}/ already exists (with a provenance record); pass --replace to update it`);
  }
  const files = hashLocalSkill(root, stagedDir);
  if (!files.some((f) => f.path === SKILL_FILE)) fail("no-skill-md", `${relOut(STAGED_SKILLS_DIR, name)}/${SKILL_FILE} does not exist`);

  const shape = { kind: record.kind, url: record.url ?? null, ref: record.ref ?? null };
  const next = { ...record };
  let localChanges;
  let verifiedAgainst = null;
  if (record.kind === "adopted") {
    let truth = record.files;
    verifiedAgainst = "record";
    if (!noUpstreamCheck) {
      try {
        truth = upstreamRows(record, env);
        verifiedAgainst = "upstream";
      } catch (err) {
        if (err instanceof VendorError && UNREACHABLE.has(err.code)) {
          fail("upstream-unreachable", `the upstream at the recorded commit could not be fetched to verify the staged files (${err.code}: ${err.message}); retry, or pass --no-upstream-check to verify against the record only`, shape);
        }
        throw err;
      }
    }
    const vsTruth = diffFiles(truth, files);
    const seen = new Set(vsTruth.map((c) => c.path));
    const vsRecord = verifiedAgainst === "upstream" ? diffFiles(record.files, files).filter((c) => !seen.has(c.path)) : [];
    const changes = [...vsTruth, ...vsRecord].sort(byPath);
    if (changes.length > 0 && !acceptLocalChanges) {
      fail("hash-mismatch", `${changes.length} staged file(s) differ from the ${verifiedAgainst === "upstream" ? "upstream at the recorded commit or from the record" : "record"}; review them, then pass --accept-local-changes to approve them as named changes`, { changes, ...shape, verifiedAgainst }, 2);
    }
    next.files = truth;
    if (vsTruth.length > 0) { localChanges = vsTruth; next.localChanges = vsTruth; } else delete next.localChanges;
    next.verifiedAgainst = verifiedAgainst;
  } else {
    next.files = fileRows(files);
  }
  next.status = "approved";
  next.approvedAt = new Date().toISOString();

  // Write the exact bytes that were hashed into a fresh destination; the staged folder is
  // never renamed into .claude/skills/.
  mkdirSync(dirname(dest), { recursive: true });
  checkProjectPath(root, dest);
  let holder = null;
  let backup = null;
  if (existsSync(dest)) {
    mkdirSync(stagedRoot, { recursive: true });
    holder = mkdtempSync(join(stagedRoot, `.previous-${name}-`));
    backup = join(holder, "skill");
    renameSync(dest, backup);
  }
  try {
    mkdirSync(dest);
    for (const f of files) {
      const target = resolve(dest, ...f.path.split("/"));
      if (!target.startsWith(dest + sep)) fail("unsafe-path", `refused to write outside the skill directory: ${f.path}`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, f.buf, { flag: "wx" });
    }
    writeRecord(dest, next);
  } catch (err) {
    const rollbackErrors = [];
    try { rmSync(dest, { recursive: true, force: true, maxRetries: 3 }); } catch (e) { rollbackErrors.push(`could not remove the partial ${relOut(SKILLS_DIR, name)}/: ${e.message}`); }
    if (backup) {
      try { renameSync(backup, dest); rmSync(holder, { recursive: true, force: true }); } catch (e) {
        rollbackErrors.push(`could not restore the previous skill from ${shown(root, backup)}: ${e.message}`);
      }
    }
    const details = { ...shape, ...(rollbackErrors.length > 0 ? { rollbackErrors } : {}) };
    if (err instanceof VendorError) { err.details = { ...err.details, ...details }; throw err; }
    fail("write-failed", `promote could not write ${relOut(SKILLS_DIR, name)}/: ${err.message}`, details);
  }
  if (holder) rmSync(holder, { recursive: true, force: true, maxRetries: 3 });
  rmSync(stagedDir, { recursive: true, force: true, maxRetries: 3 });
  setIndexEntry(root, name, null);
  const out = {
    ok: true, command: "promote", name, ...shape, subdir: record.subdir ?? null, verifiedAgainst,
    from: relOut(STAGED_SKILLS_DIR, name), to: relOut(SKILLS_DIR, name),
    status: "approved", replaced: Boolean(backup), record: next,
  };
  if (localChanges) out.localChanges = localChanges;
  return out;
}

export function cmdCompare({ root, target, env }) {
  checkName(target);
  const approvedDir = skillDirOf(root, target);
  checkProjectPath(root, approvedDir);
  const dir = existsSync(join(approvedDir, PROVENANCE_FILE)) ? approvedDir : stagedDirOf(root, target);
  checkProjectPath(root, dir);
  const record = existsSync(dir) ? readRecord(root, dir) : null;
  if (!record) fail("no-record", `no ${PROVENANCE_FILE} found for ${JSON.stringify(target)} in ${SKILLS_DIR}/ or ${STAGED_SKILLS_DIR}/`);
  if (record.kind !== "adopted") fail("not-adopted", "compare needs an adopted skill: a drafted skill has no upstream");
  if (record.seam && !seamDir(env)) fail("seam-record", `the record was written by the eval seam (${FIXTURES_ENV}); it cannot be compared outside it`);
  const sub = normalizeSubdir(record.subdir ?? ".");
  const head = resolveRef(record.url, "HEAD", env);
  const upstream = openUpstream(record.url, head.sha, env);
  let files;
  let subdirMissing = false;
  try {
    const prefix = sub ? `${sub}/` : "";
    const under = upstream.entries.filter((e) => e.type === "file" && e.path.startsWith(prefix) && !isGitMetadata(e.path));
    subdirMissing = under.length === 0;
    checkLimits(under.map((e) => ({ path: e.path, size: e.size })));
    const current = under.map((e) => ({ path: e.path.slice(prefix.length), sha256: sha256(upstream.read(e.path)) }))
      .filter((f) => f.path !== PROVENANCE_FILE);
    const status = new Map(diffFiles(record.files, current).map((c) => [c.path, c.status]));
    const all = [...new Set([...(record.files || []).map((f) => f.path), ...current.map((f) => f.path)])].sort();
    files = all.map((path) => ({ path, status: status.get(path) || "same" }));
  } finally {
    upstream.close();
  }
  const recordedRef = record.ref;
  const upstreamRef = head.sha;
  return {
    ok: true, command: "compare", seam: Boolean(seamDir(env)),
    dir: shown(root, dir), url: record.url, subdir: record.subdir ?? ".",
    status: record.status, recordedRef, upstreamRef,
    changed: recordedRef !== upstreamRef || files.some((f) => f.status !== "same"),
    subdirMissing,
    files,
  };
}

/** Summary of a record for `list`. */
function listEntry(name, dir, record) {
  const out = { name, dir, kind: record.kind ?? null, status: record.status ?? null };
  if (record.url !== undefined) out.url = record.url;
  if (record.ref !== undefined) out.ref = record.ref;
  if (record.license !== undefined) out.license = record.license;
  out.targets = isObject(record.targets) ? record.targets : {};
  if (record.seam !== undefined) out.seam = record.seam;
  out.hasRecord = true;
  return out;
}

/**
 * What an approved skill's directory now holds that its record does not account for:
 * record.files with localChanges applied, against the files on disk (the record excluded).
 * Links and special files count as changed. Returns [{ path, status }] or null.
 */
function approvedFileChanges(dir, record) {
  if (!Array.isArray(record.files)) return null;
  const expected = new Map(record.files.map((f) => [f.path, f.sha256]));
  for (const c of Array.isArray(record.localChanges) ? record.localChanges : []) {
    if (c.status === "removed") expected.delete(c.path);
    else expected.set(c.path, c.sha256);
  }
  const changes = [];
  const actual = [];
  for (const e of walkDisk(dir)) {
    if (e.path === PROVENANCE_FILE) continue;
    if (e.type !== "file") { changes.push({ path: e.path, status: e.type }); continue; }
    actual.push({ path: e.path, sha256: sha256(readFileSync(join(dir, ...e.path.split("/")))) });
  }
  const linkPaths = new Set(changes.map((c) => c.path));
  const recorded = [...expected].filter(([p]) => !linkPaths.has(p)).map(([path, h]) => ({ path, sha256: h }));
  for (const c of diffFiles(recorded, actual)) changes.push({ path: c.path, status: c.status });
  return changes.length > 0 ? changes.sort(byPath) : null;
}

export function cmdList({ root, env }) {
  const stagedRoot = stagedRootOf(root);
  const skillsRoot = skillsRootOf(root);
  checkProjectPath(root, stagedRoot);
  checkProjectPath(root, skillsRoot);
  const staged = [];
  const approved = [];
  const foreign = [];
  const problems = [];
  const problem = (name, dir, code, message) => problems.push({ name, dir, code, message });
  const dirsIn = (base) => (existsSync(base) ? readdirSync(base, { withFileTypes: true }).filter((d) => !d.name.startsWith(".")).map((d) => d.name).sort() : []);
  const load = (name, abs, dir) => {
    let record;
    try { record = readRecord(root, abs); } catch (err) { problem(name, dir, "bad-record", err.message); return undefined; }
    if (record) {
      const p = recordProblem(record);
      if (p) problem(name, dir, "bad-record", `${dir}/${PROVENANCE_FILE}: ${p}`);
    }
    return record;
  };

  let index = { skills: {} };
  try { index = readIndex(root); } catch (err) { problems.push({ name: null, dir: `${STAGED_SKILLS_DIR}/${STAGING_INDEX_FILE}`, code: err.code || "bad-index", message: err.message }); }

  const stagedNames = dirsIn(stagedRoot);
  for (const name of stagedNames) {
    const abs = join(stagedRoot, name);
    const dir = relOut(STAGED_SKILLS_DIR, name);
    if (lstatSync(abs).isSymbolicLink() || !lstatSync(abs).isDirectory()) { problem(name, dir, "unsafe-path", `${dir} is not a plain directory`); continue; }
    if (!NAME_RE.test(name)) problem(name, dir, "bad-name", `${dir}: not a valid skill name`);
    const record = load(name, abs, dir);
    if (record === undefined) continue;
    if (record === null) {
      staged.push({ name, dir, kind: null, status: null, targets: {}, hasRecord: false });
      problem(name, dir, "no-record", `${dir}/ has no ${PROVENANCE_FILE} yet (a draft not yet recorded with record-draft?)`);
      continue;
    }
    staged.push(listEntry(name, dir, record));
    const mismatch = indexMismatch(record, index.skills[name]);
    if (mismatch) problem(name, dir, "index-mismatch", mismatch);
  }
  for (const name of Object.keys(index.skills)) {
    if (!stagedNames.includes(name)) problem(name, relOut(STAGED_SKILLS_DIR, name), "index-mismatch", "the staging index names a skill that is not staged");
  }

  for (const name of dirsIn(skillsRoot)) {
    const abs = join(skillsRoot, name);
    const dir = relOut(SKILLS_DIR, name);
    if (!statSync(abs).isDirectory()) continue;
    if (!existsSync(join(abs, PROVENANCE_FILE))) { foreign.push(name); continue; }
    const record = load(name, abs, dir);
    if (!record) continue;
    approved.push(listEntry(name, dir, record));
    if (record.status === "pending-review" || record.status === "draft") {
      problem(name, dir, "unapproved-in-skills", `${dir}/ holds a skill whose record says ${record.status}: it is loaded without approval (AC-30)`);
    }
    if (record.seam === true && !seamDir(env)) problems.push({ name, dir, code: "seam-record", message: `${dir}/ has a record written by the eval seam (${FIXTURES_ENV})` });
    const changed = approvedFileChanges(abs, record);
    if (changed) problems.push({ name, dir, code: "files-changed", message: `${dir}/ differs from its record: ${changed.map((c) => `${c.path} (${c.status})`).join(", ")}`, changes: changed });
  }
  for (const s of staged) {
    if (s.seam === true && !seamDir(env)) problems.push({ name: s.name, dir: s.dir, code: "seam-record", message: `${s.dir}/ has a record written by the eval seam (${FIXTURES_ENV})` });
  }
  return {
    ok: true, command: "list", projectRoot: toPosix(root),
    stagedDir: STAGED_SKILLS_DIR, skillsDir: SKILLS_DIR,
    staged, approved, foreign, problems,
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const VALUE_FLAGS = { "--targets": "targets", "--sources": "sources", "--local-sources": "localSources" };
const BOOL_FLAGS = { "--license-ack": "licenseAck", "--replace": "replace", "--accept-local-changes": "acceptLocalChanges", "--no-upstream-check": "noUpstreamCheck" };
const COMMANDS = {
  resolve: { args: ["url", "ref"], flags: [], handler: cmdResolve },
  preview: { args: ["url", "sha", "subdir"], flags: [], handler: cmdPreview },
  stage: { args: ["url", "sha", "subdir", "name"], flags: ["targets", "licenseAck", "replace"], handler: cmdStage, project: true },
  "record-draft": { args: ["name"], flags: ["sources", "localSources", "targets"], handler: cmdRecordDraft, project: true },
  promote: { args: ["name"], flags: ["acceptLocalChanges", "replace", "noUpstreamCheck"], handler: cmdPromote, project: true },
  compare: { args: ["target"], flags: [], handler: cmdCompare, project: true },
  list: { args: [], flags: [], handler: cmdList, project: true },
};

/**
 * Strict argument order, so that an unquoted value cannot smuggle in options:
 *   [--project <dir>] <subcommand> [--] <positional>... [<subcommand flag>...]
 * `--project` only before the subcommand; exactly the subcommand's positionals next (none may
 * start with "-" or hold whitespace or control characters); then only that subcommand's own
 * flags. A `--` before the positionals ends options: nothing may follow them.
 * Returns { project, command, positionals, options, problems }.
 */
export function parseArgs(argv) {
  const out = { project: undefined, command: undefined, positionals: [], options: {}, problems: [] };
  const problem = (m) => out.problems.push(m);
  let i = 0;
  while (i < argv.length && argv[i].startsWith("-")) {
    if (argv[i] === "--project" && i + 1 < argv.length && out.project === undefined) { out.project = argv[i + 1]; i += 2; continue; }
    problem(argv[i] === "--project" ? "--project needs one value, given once" : `only --project <dir> may come before the subcommand (got ${JSON.stringify(argv[i])})`);
    return out;
  }
  out.command = argv[i];
  i += 1;
  const spec = Object.hasOwn(COMMANDS, out.command ?? "") ? COMMANDS[out.command] : null;
  if (!spec) return out;
  let endOfOptions = false;
  if (argv[i] === "--") { endOfOptions = true; i += 1; }
  for (let n = 0; n < spec.args.length; n += 1, i += 1) {
    const arg = argv[i];
    if (arg === undefined) { problem(`${out.command} takes ${spec.args.map((a) => `<${a}>`).join(" ")}`); return out; }
    if (arg.startsWith("-")) { problem(`<${spec.args[n]}> may not start with "-" (got ${JSON.stringify(arg)}); options come after the positionals`); return out; }
    if (CONTROL_OR_SPACE.test(arg)) { problem(`<${spec.args[n]}> may not contain whitespace or control characters (got ${JSON.stringify(arg)})`); return out; }
    out.positionals.push(arg);
  }
  const flagNames = Object.fromEntries(Object.entries({ ...VALUE_FLAGS, ...BOOL_FLAGS }).filter(([, k]) => spec.flags.includes(k)));
  while (i < argv.length) {
    const arg = argv[i];
    if (endOfOptions) { problem(`nothing may follow the positionals after "--" (got ${JSON.stringify(arg)})`); return out; }
    if (!Object.hasOwn(flagNames, arg)) {
      problem(arg.startsWith("-") ? `${out.command} does not take ${arg}` : `${out.command} takes ${spec.args.length} positional argument(s); unexpected ${JSON.stringify(arg)}`);
      return out;
    }
    const key = flagNames[arg];
    if (Object.hasOwn(out.options, key)) { problem(`${arg} given twice`); return out; }
    if (Object.hasOwn(VALUE_FLAGS, arg)) {
      if (i + 1 >= argv.length) { problem(`${arg} needs a value`); return out; }
      out.options[key] = argv[i + 1];
      i += 2;
    } else {
      out.options[key] = true;
      i += 1;
    }
  }
  return out;
}

/** Runs one CLI invocation. Returns { result, exitCode }; never throws. */
export async function run(argv, env = process.env) {
  const parsed = parseArgs(argv);
  const command = parsed.command;
  try {
    const spec = Object.hasOwn(COMMANDS, command ?? "") ? COMMANDS[command] : null;
    if (parsed.problems.length > 0) fail("usage", parsed.problems.join("; "));
    if (!spec) fail("usage", `unknown subcommand ${JSON.stringify(command ?? "")}; one of ${Object.keys(COMMANDS).join(", ")}`);
    const rest = parsed.positionals;
    const input = { ...parsed.options, project: parsed.project, env, ...Object.fromEntries(spec.args.map((a, i) => [a, rest[i]])) };
    if (spec.project) input.root = resolve(await projectRootOf(parsed.project, env));
    const result = spec.handler(input);
    if (input.root && result.projectRoot === undefined) result.projectRoot = toPosix(input.root);
    return { result, exitCode: 0 };
  } catch (err) {
    if (err instanceof VendorError) {
      return { result: { ok: false, command: command ?? null, code: err.code, message: err.message, ...err.details }, exitCode: err.exitCode };
    }
    return { result: { ok: false, command: command ?? null, code: "internal", message: err.message }, exitCode: 1 };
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
  const { result, exitCode } = await run(process.argv.slice(2));
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = exitCode;
}
