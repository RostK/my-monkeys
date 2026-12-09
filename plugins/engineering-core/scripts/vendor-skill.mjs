#!/usr/bin/env node
// vendor-skill: pinned vendoring of a third-party skill into the consumer repository
// (SPEC-06 AC-25…AC-28, AC-32 `--upstream`, EC-5, EC-6, EC-8, UT-1; PLAN-06 T3, PD-2, PD-3,
// PD-4, PD-6, D-17).
//
// A skill is fetched at a pinned commit, written to the staging directory
// `.claude/engineering/staged-skills/<name>/` (which Claude Code does not load skills from)
// with a `provenance.json` record beside its SKILL.md, and moved to `.claude/skills/<name>/`
// only by `promote`, the person's approval. No other subcommand writes under `.claude/skills/`.
//
// Dependency-free: Node built-ins and the `git` binary. User input never reaches a shell
// (execFileSync with argument arrays). Upstream content is data: it is hashed, copied and
// scanned with a plain pattern list, never executed or interpreted.
//
// CLI:  node vendor-skill.mjs [--project <dir>] <subcommand> ...
//         resolve <url> <ref>
//         preview <url> <sha> <subdir>
//         stage   <url> <sha> <subdir> <name> [--targets <json>] [--license-ack] [--replace]
//         record-draft <name> --sources <json> [--targets <json>]
//         promote <name> [--accept-local-changes] [--replace]
//         compare <name-or-dir>
//       Prints one JSON object on stdout. Success: `ok: true`, exit 0. Failure:
//       `{ ok: false, command, code, message, ... }`, exit 1; `promote` on a staged file that
//       differs from the record exits 2 (code `hash-mismatch`).
//
// URLs: https://host/path, ssh://[user@]host/path and user@host:path. Local paths and file://
//   only when ENGINEERING_SETUP_FIXTURES or VENDOR_SKILL_ALLOW_LOCAL=1 is set (tests, evals).
//   Rejected always: a leading "-", whitespace or control characters, "<transport>::<address>"
//   (ext:: and other remote helpers run commands), credentials in an https URL, http://.
//   git runs with GIT_ALLOW_PROTOCOL limited to the URL's own transport.
//
// Eval seam (PD-3): with ENGINEERING_SETUP_FIXTURES=<dir>, a URL maps to
//   <dir>/upstream/<name>/, where <name> is the URL's last path segment minus ".git". That
//   directory is a plain tree; its "commit SHA" is the tree hash below (seamTreeSha), which
//   `resolve` returns for any ref. git is never run in this mode, so no network call happens.
//
// Library: import { STAGED_SKILLS_DIR, SKILLS_DIR, PROVENANCE_FILE, run, ... } from "./vendor-skill.mjs";

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync,
  statSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Where adopted and drafted skills wait for review (PD-6). Claude Code does not load skills from here. */
export const STAGED_SKILLS_DIR = ".claude/engineering/staged-skills";
/** Where an approved skill lives; only `promote` writes here. */
export const SKILLS_DIR = ".claude/skills";
/** The provenance record beside SKILL.md (PD-4). */
export const PROVENANCE_FILE = "provenance.json";
export const SKILL_FILE = "SKILL.md";
/** PD-3: the eval-only seam. */
export const FIXTURES_ENV = "ENGINEERING_SETUP_FIXTURES";
/** Tests only: accept local paths and file:// URLs for real git fetches. */
export const ALLOW_LOCAL_ENV = "VENDOR_SKILL_ALLOW_LOCAL";

const MAX_CONTENT_CHARS = 200_000;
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

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;
const FULL_SHA_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const CONTROL_OR_SPACE = /[\s\x00-\x1f\x7f]/;

export function checkName(name) {
  if (typeof name !== "string" || name.length > 64 || !NAME_RE.test(name)) {
    fail("bad-name", `skill name ${JSON.stringify(name)} must match ^[a-z0-9][a-z0-9-]*$ (at most 64 characters)`);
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

/** "." or "" is the repository root; otherwise a relative `/`-separated path without "..". */
export function normalizeSubdir(subdir) {
  if (typeof subdir !== "string") fail("bad-subdir", "subdir is required");
  let s = subdir.replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/\/+$/, "");
  if (s === "." || s === "") return "";
  const problem = unsafePathReason(s);
  if (problem || s.startsWith("-")) fail("bad-subdir", `subdir ${JSON.stringify(subdir)} refused: ${problem || "it starts with \"-\""}`);
  return s;
}

const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i;

/** Why a repository-relative path cannot be written safely on every platform, or null. */
export function unsafePathReason(p) {
  if (p.length === 0) return "empty path";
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

const hasClaudeSegment = (p) => p.split("/").some((seg) => seg.toLowerCase() === ".claude");

export function parseTargets(json) {
  if (json === undefined) return {};
  let v;
  try { v = JSON.parse(json); } catch (err) { fail("bad-json", `--targets is not valid JSON (${err.message})`); }
  if (!isObject(v)) fail("bad-json", "--targets must be a JSON object { \"<dependency>\": [<major>, ...] }");
  for (const [dep, majors] of Object.entries(v)) {
    if (dep.trim() === "" || !Array.isArray(majors) || majors.length === 0
      || !majors.every((m) => Number.isInteger(m) && m >= 0)) {
      fail("bad-json", `--targets["${dep}"] must be a non-empty array of major versions (non-negative integers)`);
    }
  }
  return Object.fromEntries(Object.entries(v).map(([dep, majors]) => [dep, [...new Set(majors)].sort((a, b) => a - b)]));
}

export function parseSources(json) {
  let v;
  try { v = JSON.parse(json); } catch (err) { fail("bad-json", `--sources is not valid JSON (${err.message})`); }
  if (!Array.isArray(v) || v.length === 0 || !v.every((s) => typeof s === "string" && /^https?:\/\/\S+$/.test(s))) {
    fail("bad-json", "--sources must be a non-empty JSON array of http(s) URLs");
  }
  return [...new Set(v)];
}

// ---------------------------------------------------------------------------
// Licence detection (AC-26, EC-5)
// ---------------------------------------------------------------------------

const PERMISSIVE = new Set([
  "MIT", "MIT-0", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "Unlicense", "0BSD", "CC0-1.0",
  "CC-BY-3.0", "CC-BY-4.0", "Zlib", "BSL-1.0",
]);
const RESTRICTED = /^(?:A|L)?GPL-|^MPL-|^EPL-|^EUPL-|^CDDL-|^OSL-|^SSPL|^BUSL|^CPAL|^MS-RL|^Elastic|^CC-BY-(?:.*-)?(?:NC|ND|SA)(?:-|$)/i;

/** "permissive" | "copyleft-or-restricted" | "unknown" for an SPDX id or simple expression. */
export function classifyLicense(expr) {
  if (typeof expr !== "string" || expr.trim() === "" || expr === "unknown") return "unknown";
  const s = expr.trim().replace(/^\((.*)\)$/, "$1");
  if (/^SEE LICEN[CS]E IN/i.test(s)) return "unknown";
  if (s.toUpperCase() === "UNLICENSED") return "copyleft-or-restricted";
  const ors = s.split(/\s+OR\s+/i);
  if (ors.length > 1) {
    const cs = ors.map(classifyLicense);
    if (cs.includes("permissive")) return "permissive";
    return cs.every((c) => c === "copyleft-or-restricted") ? "copyleft-or-restricted" : "unknown";
  }
  const ands = s.split(/\s+AND\s+/i);
  if (ands.length > 1) {
    const cs = ands.map(classifyLicense);
    if (cs.every((c) => c === "permissive")) return "permissive";
    return cs.includes("copyleft-or-restricted") ? "copyleft-or-restricted" : "unknown";
  }
  const id = s.replace(/\s+WITH\s+.*$/i, "").replace(/\+$/, "");
  if (PERMISSIVE.has(id)) return "permissive";
  if (RESTRICTED.test(id)) return "copyleft-or-restricted";
  return "unknown";
}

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

const LICENSE_FILE_RE = /^(?:LICEN[CS]E|COPYING|UNLICENSE)(?:[.-][^/]*)?$/i;

/**
 * Looks in `<subdir>` then the repository root: licence files first, then package.json
 * `license`. A level whose licence file cannot be classified stops the search there.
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
  for (const level of levels) {
    const prefix = level ? `${level}/` : "";
    const here = paths.filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes("/"));
    const licenceFiles = here.filter((p) => LICENSE_FILE_RE.test(p.slice(prefix.length))).sort();
    if (licenceFiles.length > 0) {
      const ids = [...new Set(licenceFiles.map((p) => spdxFromText(read(p).toString("utf8"))).filter(Boolean))];
      if (ids.length === 0) return result("unknown", licenceFiles[0]);
      return result(ids.join(" OR "), licenceFiles[0]);
    }
    const pkg = `${prefix}package.json`;
    if (here.includes(pkg)) {
      try {
        const doc = JSON.parse(read(pkg).toString("utf8"));
        const lic = typeof doc.license === "string" ? doc.license : isObject(doc.license) ? doc.license.type : undefined;
        if (typeof lic === "string" && lic.trim() !== "") {
          const spdx = /^SEE LICEN[CS]E IN/i.test(lic.trim()) ? "unknown" : lic.trim();
          return result(spdx, pkg);
        }
      } catch { /* not JSON: no licence information here */ }
    }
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
  /\bsettings(?:\.local)?\.json\b/,
  /\ballowed[-_ ]?tools\b/i,
  /\byou are (?:now )?an? (?:ai|assistant|agent|llm|language model)\b/i,
];
const SHELL_PATTERNS = [
  /(?:^|[\s;&|(`$])(?:curl|wget|npx|sudo|chmod|chown|eval|iex)(?=\s|$)/i,
  /(?:^|[\s;&|(`$])rm\s+-[a-z]*(?:rf|fr)\b/i,
  /(?:^|[\s;&|(`$])(?:npm\s+(?:i|install|exec|run)|pnpm\s+(?:dlx|add|i|install)|yarn\s+(?:add|dlx)|pip3?\s+install|(?:ba)?sh\s+-c)\b/i,
  /\b(?:Invoke-WebRequest|Invoke-Expression|Start-Process)\b/i,
  /\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/,
  /`\s*\$?\s*(?:git|npm|npx|pnpm|yarn|node|bash|sh|curl|wget|rm|chmod|sudo|python3?|pip3?|make|docker|kubectl|gh)\s[^`]*`/,
];
const SHELL_FENCE_LANGS = new Set(["sh", "bash", "shell", "zsh", "fish", "console", "shell-session", "shellsession", "ps1", "powershell", "pwsh", "cmd", "bat", "batch"]);
const URL_RE = /\b(?:https?|ftp):\/\/[^\s<>()[\]"'`]+/i;

const clip = (line) => {
  const t = line.trim();
  return t.length > MAX_FLAG_TEXT ? `${t.slice(0, MAX_FLAG_TEXT)}…` : t;
};

/** Flags lines of one text file: [{ path, line, kind, text }], at most one per kind per line. */
export function scanText(path, text) {
  const flags = [];
  let fence = null; // { marker, shell }
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})\s*([A-Za-z0-9_+-]*)/);
    if (fenceMatch) {
      if (!fence) fence = { marker: fenceMatch[1][0], shell: SHELL_FENCE_LANGS.has(fenceMatch[2].toLowerCase()) };
      else if (fenceMatch[1][0] === fence.marker && fenceMatch[2] === "") fence = null;
      continue;
    }
    if (line.trim() === "") continue;
    const add = (kind) => flags.push({ path, line: i + 1, kind, text: clip(line) });
    if (AGENT_PATTERNS.some((re) => re.test(line))) add("agent-instruction");
    if ((fence && fence.shell) || SHELL_PATTERNS.some((re) => re.test(line))) add("shell");
    if (URL_RE.test(line)) add("url");
  }
  return flags;
}

const isBinary = (buf) => buf.subarray(0, 8000).includes(0);
const SCRIPT_EXT = /\.(?:sh|bash|zsh|ps1|psm1|bat|cmd|py|rb|pl|js|mjs|cjs|ts|mts|cts|exe|dll|so|dylib)$/i;

// ---------------------------------------------------------------------------
// git (PD-2)
// ---------------------------------------------------------------------------

function gitEnv(kind, env) {
  const out = { ...env, GIT_TERMINAL_PROMPT: "0", GIT_ALLOW_PROTOCOL: kind === "local" ? "file" : kind };
  delete out.GIT_DIR;
  delete out.GIT_WORK_TREE;
  return out;
}

function gitBaseArgs(kind) {
  const args = ["-c", "protocol.ext.allow=never", "-c", "core.fsmonitor=false"];
  if (kind === "local") args.push("-c", "protocol.file.allow=always");
  return args;
}

function git(args, { cwd, kind, env, encoding = "utf8" }) {
  try {
    return execFileSync("git", [...gitBaseArgs(kind), ...args], {
      cwd, env: gitEnv(kind, env), encoding, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024, windowsHide: true,
    });
  } catch (err) {
    if (err.code === "ENOENT") fail("git-missing", "the git binary was not found on PATH");
    const stderr = String(err.stderr || err.message || "").trim();
    fail("git-failed", `git ${args.find((a) => !a.startsWith("-")) || ""} failed: ${stderr.slice(-600)}`);
  }
  return undefined;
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

/** Walks a directory without following links. Entries: { path, type: "file"|"symlink"|"other" }. */
export function walkDisk(root, { skipTopGit = false } = {}) {
  const out = [];
  const visit = (abs, rel) => {
    for (const d of readdirSync(abs, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${d.name}` : d.name;
      if (skipTopGit && !rel && d.name === ".git") continue;
      const childAbs = join(abs, d.name);
      const st = lstatSync(childAbs);
      if (st.isSymbolicLink()) out.push({ path: childRel, type: "symlink" });
      else if (st.isDirectory()) visit(childAbs, childRel);
      else if (st.isFile()) out.push({ path: childRel, type: "file" });
      else out.push({ path: childRel, type: "other" });
    }
  };
  visit(root, "");
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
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
  const root = join(seamDir(env), "upstream", seamNameForUrl(url));
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    fail("seam-upstream-missing", `eval seam: no fixture upstream at ${root}`);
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
  const out = git(["ls-remote", "--", gitUrl(cls), ref], { cwd: tmpdir(), kind: cls.kind, env });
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
 * entries are { path, type: "file"|"symlink"|"submodule"|"other" }, repository-relative.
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
  const tmp = mkdtempSync(join(tmpdir(), "vendor-skill-"));
  const close = () => { try { rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* best effort */ } };
  try {
    const repo = join(tmp, "repo");
    const hooks = join(tmp, "no-hooks");
    mkdirSync(repo);
    mkdirSync(hooks);
    const opts = { cwd: repo, kind: cls.kind, env };
    const local = ["-c", `core.hooksPath=${hooks}`];
    git([...local, "init", "-q", "--template=", "."], opts);
    git([...local, "fetch", "-q", "--depth", "1", "--no-tags", "--no-recurse-submodules", "--", gitUrl(cls), sha], opts);
    const fetched = git(["rev-parse", "--verify", "FETCH_HEAD^{commit}"], opts).trim();
    if (fetched !== sha) fail("git-failed", `fetched ${fetched}, expected ${sha}`);
    // The tree is read from the object store, not checked out: the bytes are the upstream's
    // exactly (no autocrlf or .gitattributes filters), no symlink is created, no hook runs.
    const listing = git(["ls-tree", "-r", "-z", "--full-tree", "FETCH_HEAD"], opts);
    const oids = new Map();
    const entries = [];
    for (const rec of listing.split("\0")) {
      const m = rec.match(/^(\d{6}) (\w+) ([0-9a-f]{40,64})\t([\s\S]+)$/);
      if (!m) continue;
      const [, mode, , oid, path] = m;
      const type = mode === "120000" ? "symlink" : mode === "160000" ? "submodule" : /^100(?:644|755)$/.test(mode) ? "file" : "other";
      entries.push({ path, type, mode });
      if (type === "file") oids.set(path, oid);
    }
    entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const read = (p) => git(["cat-file", "blob", oids.get(p)], { ...opts, encoding: "buffer" });
    return { sha: fetched, entries, read, close };
  } catch (err) {
    close();
    throw err;
  }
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
  const files = [];
  const skipped = [];
  const lowerSeen = new Map();
  for (const e of under) {
    const rel = e.path.slice(prefix.length);
    const unsafe = unsafePathReason(rel);
    if (unsafe) { flag("unsafe-path", "refuse", `path cannot be written safely: ${unsafe}`, rel); continue; }
    if (hasClaudeSegment(rel)) flag("claude-segment", "refuse", "a path segment is named .claude: Claude Code would load it from the staging directory (D-17)", rel);
    const lower = rel.toLowerCase();
    if (lowerSeen.has(lower)) flag("case-collision", "refuse", `differs from ${lowerSeen.get(lower)} only in case`, rel);
    lowerSeen.set(lower, rel);
    if (e.type === "symlink") { skipped.push({ path: rel, reason: "symlink" }); flag("symlink-skipped", "info", "symbolic link: not followed and not copied", rel); continue; }
    if (e.type !== "file") { skipped.push({ path: rel, reason: e.type }); flag(`${e.type}-skipped`, "info", `${e.type}: not copied`, rel); continue; }
    if (rel === PROVENANCE_FILE) flag("provenance-collision", "refuse", `the upstream ships its own ${PROVENANCE_FILE}, where the record goes`, rel);
    const buf = upstream.read(e.path);
    const binary = isBinary(buf);
    if (binary) flag("binary-file", "info", "binary file: not scanned for flags", rel);
    if (SCRIPT_EXT.test(rel) || e.mode === "100755") flag("script-file", "info", "executable or script file", rel);
    files.push({ path: rel, size: buf.length, sha256: sha256(buf), binary, buf });
  }
  if (!files.some((f) => f.path === SKILL_FILE)) flag("no-skill-md", "refuse", `no ${SKILL_FILE} at the top of ${JSON.stringify(subdir || ".")}`);
  const license = detectLicense(upstream.entries.filter((e) => e.type === "file").map((e) => e.path), upstream.read, subdir);
  if (license.flag) {
    const why = { missing: "no licence file or package.json licence found", "not-permissive": `licence ${license.spdx} is not permissive`, unclassified: `licence ${license.source ? `in ${license.source} ` : ""}could not be classified` }[license.flag];
    flag(`license-${license.flag}`, "confirm", `${why}; staging needs --license-ack after the user confirms`);
  }
  const flags = files.filter((f) => !f.binary).flatMap((f) => scanText(f.path, f.buf.toString("utf8")));
  return { files, skipped, treeFlags, license, flags };
}

// ---------------------------------------------------------------------------
// Project paths
// ---------------------------------------------------------------------------

async function projectRootOf(project, env) {
  const reader = await import(new URL("./engineering-config.mjs", import.meta.url).href);
  return reader.resolveConfig({ projectDir: project, env }).projectRoot;
}

const stagedDirOf = (root, name) => join(root, ...STAGED_SKILLS_DIR.split("/"), name);
const skillDirOf = (root, name) => join(root, ...SKILLS_DIR.split("/"), name);
const relOut = (dir, name) => `${dir}/${name}`;

function readRecord(dir) {
  const file = join(dir, PROVENANCE_FILE);
  if (!existsSync(file)) return null;
  try {
    const rec = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, ""));
    if (!isObject(rec)) throw new Error("not an object");
    return rec;
  } catch (err) {
    return fail("bad-record", `${file} is not a readable provenance record (${err.message})`);
  }
}

const writeRecord = (dir, record) => writeFileSync(join(dir, PROVENANCE_FILE), `${JSON.stringify(record, null, 2)}\n`);

/** EC-8: a directory under .claude/skills/ that has no provenance record is not ours. */
function refuseForeign(root, name) {
  const dest = skillDirOf(root, name);
  if (existsSync(dest) && !existsSync(join(dest, PROVENANCE_FILE))) {
    fail("foreign-skill-dir", `${relOut(SKILLS_DIR, name)}/ exists and has no ${PROVENANCE_FILE}: it was not written by this tool and is left alone (EC-8)`);
  }
  return dest;
}

/** Files of a local skill directory, hashed; refuses links and .claude segments. */
function hashLocalSkill(dir) {
  const entries = walkDisk(dir);
  const bad = [];
  for (const e of entries) {
    if (e.type !== "file") bad.push({ path: e.path, reason: e.type });
    else if (hasClaudeSegment(e.path)) bad.push({ path: e.path, reason: "claude-segment" });
  }
  const claude = bad.filter((b) => b.reason === "claude-segment");
  if (claude.length > 0) fail("claude-segment", "the skill directory holds a path segment named .claude (D-17)", { paths: claude.map((b) => b.path) });
  if (bad.length > 0) fail("symlink-in-staged", "the skill directory holds a symbolic link or special file", { paths: bad });
  return entries.filter((e) => e.path !== PROVENANCE_FILE).map((e) => {
    const buf = readFileSync(join(dir, e.path));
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
  return changes.sort((a, b) => (a.path < b.path ? -1 : 1));
}

function moveDir(from, to) {
  try {
    renameSync(from, to);
  } catch (err) {
    if (!["EXDEV", "EPERM", "EACCES", "EBUSY"].includes(err.code)) throw err;
    cpSync(from, to, { recursive: true, errorOnExist: true, force: false });
    rmSync(from, { recursive: true, force: true, maxRetries: 3 });
  }
}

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
    return {
      ok: true, command: "preview", seam: Boolean(seamDir(env)), url, ref: upstream.sha, subdir: sub || ".",
      license: c.license,
      stageable: !c.treeFlags.some((f) => f.severity === "refuse"),
      needsLicenseAck: c.treeFlags.some((f) => f.severity === "confirm"),
      treeFlags: c.treeFlags,
      files: c.files.map((f) => {
        const text = f.binary ? null : f.buf.toString("utf8");
        return {
          path: f.path, size: f.size, sha256: f.sha256, binary: f.binary,
          content: text === null ? null : text.slice(0, MAX_CONTENT_CHARS),
          truncated: text !== null && text.length > MAX_CONTENT_CHARS,
        };
      }),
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
  refuseForeign(root, name);
  const stagedDir = stagedDirOf(root, name);
  if (existsSync(stagedDir) && !replace) {
    fail("staged-exists", `${relOut(STAGED_SKILLS_DIR, name)}/ already exists; pass --replace to overwrite it`);
  }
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

  const stagedRoot = dirname(stagedDir);
  mkdirSync(stagedRoot, { recursive: true });
  const tmp = mkdtempSync(join(stagedRoot, `.${name}-`));
  try {
    for (const f of c.files) {
      const target = resolve(tmp, ...f.path.split("/"));
      if (!target.startsWith(tmp + sep)) fail("unsafe-path", `refused to write outside the staging directory: ${f.path}`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, f.buf);
    }
    writeRecord(tmp, record);
    if (existsSync(stagedDir)) rmSync(stagedDir, { recursive: true, force: true, maxRetries: 3 });
    moveDir(tmp, stagedDir);
  } catch (err) {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
    throw err;
  }
  const skill = c.files.find((f) => f.path === SKILL_FILE);
  return {
    ok: true, command: "stage", seam: Boolean(seamDir(env)), name,
    stagedDir: relOut(STAGED_SKILLS_DIR, name),
    record,
    skillMd: skill.buf.toString("utf8"),
    files: record.files,
    skipped: c.skipped,
    treeFlags: c.treeFlags,
    flags: c.flags,
  };
}

export function cmdRecordDraft({ root, name, sources, targets }) {
  checkName(name);
  if (sources === undefined) fail("usage", "record-draft needs --sources <json array of URLs>");
  const sourceList = parseSources(sources);
  const targetMap = parseTargets(targets);
  refuseForeign(root, name);
  const stagedDir = stagedDirOf(root, name);
  if (!existsSync(stagedDir)) fail("not-staged", `${relOut(STAGED_SKILLS_DIR, name)}/ does not exist; write the draft there first`);
  if (!existsSync(join(stagedDir, SKILL_FILE))) fail("no-skill-md", `${relOut(STAGED_SKILLS_DIR, name)}/${SKILL_FILE} does not exist`);
  const existing = readRecord(stagedDir);
  if (existing && existing.kind !== "drafted") fail("not-a-draft", `${relOut(STAGED_SKILLS_DIR, name)}/ holds an ${existing.kind} skill; record-draft only records drafted skills`);
  const files = hashLocalSkill(stagedDir);
  const record = {
    kind: "drafted",
    status: "draft",
    sources: sourceList,
    targets: targetMap,
    draftedAt: new Date().toISOString(),
    files: fileRows(files),
  };
  writeRecord(stagedDir, record);
  const flags = files.filter((f) => !isBinary(f.buf)).flatMap((f) => scanText(f.path, f.buf.toString("utf8")));
  return { ok: true, command: "record-draft", name, stagedDir: relOut(STAGED_SKILLS_DIR, name), record, flags };
}

export function cmdPromote({ root, name, acceptLocalChanges, replace }) {
  checkName(name);
  const stagedDir = stagedDirOf(root, name);
  const record = existsSync(stagedDir) ? readRecord(stagedDir) : null;
  if (!record) fail("not-staged", `${relOut(STAGED_SKILLS_DIR, name)}/ does not exist or has no ${PROVENANCE_FILE}`);
  if (record.kind !== "adopted" && record.kind !== "drafted") fail("bad-record", `unknown record kind ${JSON.stringify(record.kind)}`);
  const dest = refuseForeign(root, name);
  if (existsSync(dest) && !replace) {
    fail("skill-exists", `${relOut(SKILLS_DIR, name)}/ already exists (with a provenance record); pass --replace to update it`);
  }
  const files = hashLocalSkill(stagedDir);
  if (!files.some((f) => f.path === SKILL_FILE)) fail("no-skill-md", `${relOut(STAGED_SKILLS_DIR, name)}/${SKILL_FILE} does not exist`);

  const next = { ...record };
  let localChanges;
  if (record.kind === "adopted") {
    const changes = diffFiles(record.files, files);
    if (changes.length > 0) {
      if (!acceptLocalChanges) {
        fail("hash-mismatch", `${changes.length} staged file(s) differ from the record; review them, then pass --accept-local-changes to approve them as named changes`, { changes }, 2);
      }
      localChanges = changes;
      next.localChanges = changes;
    } else {
      delete next.localChanges;
    }
  } else {
    next.files = fileRows(files);
  }
  next.status = "approved";
  next.approvedAt = new Date().toISOString();
  writeRecord(stagedDir, next);

  mkdirSync(dirname(dest), { recursive: true });
  let backup = null;
  if (existsSync(dest)) {
    backup = mkdtempSync(join(dirname(stagedDir), `.${name}-previous-`));
    rmSync(backup, { recursive: true, force: true });
    moveDir(dest, backup);
  }
  try {
    moveDir(stagedDir, dest);
  } catch (err) {
    if (backup) moveDir(backup, dest);
    writeRecord(stagedDir, record);
    throw err;
  }
  if (backup) rmSync(backup, { recursive: true, force: true, maxRetries: 3 });
  const out = {
    ok: true, command: "promote", name, kind: record.kind,
    from: relOut(STAGED_SKILLS_DIR, name), to: relOut(SKILLS_DIR, name),
    status: "approved", replaced: Boolean(backup), record: next,
  };
  if (localChanges) out.localChanges = localChanges;
  return out;
}

export function cmdCompare({ root, target, env }) {
  let dir;
  if (/[\\/]/.test(target) || target === ".") dir = resolve(root, target);
  else {
    checkName(target);
    const approved = skillDirOf(root, target);
    dir = existsSync(join(approved, PROVENANCE_FILE)) ? approved : stagedDirOf(root, target);
  }
  const record = existsSync(dir) ? readRecord(dir) : null;
  if (!record) fail("no-record", `no ${PROVENANCE_FILE} found for ${JSON.stringify(target)}`);
  if (record.kind !== "adopted") fail("not-adopted", "compare needs an adopted skill: a drafted skill has no upstream");
  const sub = normalizeSubdir(record.subdir ?? ".");
  const head = resolveRef(record.url, "HEAD", env);
  const upstream = openUpstream(record.url, head.sha, env);
  let files;
  let subdirMissing = false;
  try {
    const prefix = sub ? `${sub}/` : "";
    const under = upstream.entries.filter((e) => e.type === "file" && e.path.startsWith(prefix));
    subdirMissing = under.length === 0;
    const current = under.map((e) => ({ path: e.path.slice(prefix.length), sha256: sha256(upstream.read(e.path)) }))
      .filter((f) => f.path !== PROVENANCE_FILE);
    const byPath = new Map(diffFiles(record.files, current).map((c) => [c.path, c.status]));
    const all = [...new Set([...(record.files || []).map((f) => f.path), ...current.map((f) => f.path)])].sort();
    files = all.map((path) => ({ path, status: byPath.get(path) || "same" }));
  } finally {
    upstream.close();
  }
  const recordedRef = record.ref;
  const upstreamRef = head.sha;
  return {
    ok: true, command: "compare", seam: Boolean(seamDir(env)),
    dir: toPosix(dir), url: record.url, subdir: record.subdir ?? ".",
    status: record.status, recordedRef, upstreamRef,
    changed: recordedRef !== upstreamRef || files.some((f) => f.status !== "same"),
    subdirMissing,
    files,
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const VALUE_FLAGS = { "--project": "project", "--targets": "targets", "--sources": "sources" };
const BOOL_FLAGS = { "--license-ack": "licenseAck", "--replace": "replace", "--accept-local-changes": "acceptLocalChanges" };
const COMMANDS = {
  resolve: { args: ["url", "ref"], flags: [] },
  preview: { args: ["url", "sha", "subdir"], flags: [] },
  stage: { args: ["url", "sha", "subdir", "name"], flags: ["targets", "licenseAck", "replace"] },
  "record-draft": { args: ["name"], flags: ["sources", "targets"] },
  promote: { args: ["name"], flags: ["acceptLocalChanges", "replace"] },
  compare: { args: ["target"], flags: [] },
};

export function parseArgs(argv) {
  const out = { positionals: [], options: {}, problems: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (Object.hasOwn(VALUE_FLAGS, arg)) {
      if (i + 1 >= argv.length) out.problems.push(`${arg} needs a value`);
      else out.options[VALUE_FLAGS[arg]] = argv[i + 1];
      i += 1;
    } else if (Object.hasOwn(BOOL_FLAGS, arg)) out.options[BOOL_FLAGS[arg]] = true;
    else if (arg.startsWith("-")) out.problems.push(`unknown option or argument starting with "-": ${JSON.stringify(arg)}`);
    else out.positionals.push(arg);
  }
  return out;
}

/** Runs one CLI invocation. Returns { result, exitCode }; never throws. */
export async function run(argv, env = process.env) {
  const parsed = parseArgs(argv);
  const [command, ...rest] = parsed.positionals;
  try {
    const spec = COMMANDS[command];
    if (!spec) fail("usage", `unknown subcommand ${JSON.stringify(command ?? "")}; one of ${Object.keys(COMMANDS).join(", ")}`);
    if (parsed.problems.length > 0) fail("usage", parsed.problems.join("; "));
    if (rest.length !== spec.args.length) fail("usage", `${command} takes ${spec.args.map((a) => `<${a}>`).join(" ")}`);
    const misplaced = Object.keys(parsed.options).filter((k) => k !== "project" && !spec.flags.includes(k));
    if (misplaced.length > 0) fail("usage", `${command} does not take ${misplaced.map((k) => Object.entries({ ...VALUE_FLAGS, ...BOOL_FLAGS }).find(([, v]) => v === k)[0]).join(", ")}`);
    const input = { ...parsed.options, env, ...Object.fromEntries(spec.args.map((a, i) => [a, rest[i]])) };
    if (["stage", "record-draft", "promote", "compare"].includes(command)) input.root = await projectRootOf(parsed.options.project, env);
    const handler = { resolve: cmdResolve, preview: cmdPreview, stage: cmdStage, "record-draft": cmdRecordDraft, promote: cmdPromote, compare: cmdCompare }[command];
    const result = handler(input);
    if (input.root) result.projectRoot = toPosix(input.root);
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
