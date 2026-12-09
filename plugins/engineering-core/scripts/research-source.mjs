#!/usr/bin/env node
// research-source: the eval-only seam of engineering-core:setup's `research` mode (SPEC-06
// AC-31, AC-34, D-16; PLAN-06 PD-3 and §2a "PD-3, AC-31"). It is not a user feature.
//
// With ENGINEERING_SETUP_FIXTURES=<dir> set, `research` sends every search and every fetch
// through this script instead of a web tool, so each query string is an argument of a visible
// Bash tool call (an eval's `tool_used` grader reads it) and every result comes from recorded
// fixtures. Without the variable, `search` and `fetch` refuse (`no-seam`) and the skill uses
// its normal sources; it runs `status` once and does not call this script again.
//
// Read-only: no network, no writes, no child processes. Node built-ins only.
//
// CLI:  node research-source.mjs status
//         -> { ok: true, command: "status", seam: <bool>, script: "<absolute path of this file>" }
//            exit 0. `script` is the exact path the skill hands to a delegated agent.
//       node research-source.mjs search "<query>"
//         -> { ok: true, command: "search", query,
//              categories: { a: [result], b: [result], c: [result], d: [result] },
//              diagnostics: [ { file, message } ] }                                exit 0
//            Every recorded result whose fixture `technology` appears in the query (case-
//            insensitive, as a whole word or phrase), grouped by the fixture's category, in
//            file-name order then recorded order. A result is returned without `content`;
//            it carries `technology` and `category`. No match -> four empty lists.
//       node research-source.mjs fetch "<url>"
//         -> { ok: true, command: "fetch", url, technology, category, title, publisher,
//              updated, targets, license, content }                                exit 0
//            The first recorded result with exactly that `url`.
//       Failure: { ok: false, command, code, message }, exit 1. Codes: `no-seam` (the variable
//       is unset or empty), `usage`, `not-recorded` (fetch: no result has that url),
//       `no-content` (fetch: the result has no `content`).
//
// Fixture format: <dir>/research/*.json (other files and subdirectories are ignored), each
//   {
//     "technology": "Playwright",            // the name a query must contain to match
//     "category": "a" | "b" | "c" | "d",     // AC-22: (a) vendor skills / rule sets,
//                                            //   (b) official guidance, (c) deterministic
//                                            //   detectors, (d) community material
//     "results": [
//       { "url": "https://...", "title": "...", "publisher": "...",
//         "updated": "2026-10-01" | null,    // last-updated date when known
//         "targets": "1.x" | null,           // the technology version the source targets
//         "license": "MIT" | null,           // for content to be vendored
//         "snippet": "...",                  // what a search result shows
//         "content": "..." }                 // optional: what `fetch` returns
//     ]
//   }
// A file that is not valid JSON or not of this shape is skipped and named in `diagnostics`;
// a result without a string `url` is skipped the same way.
//
// Library: import { FIXTURES_ENV, loadFixtures, search, fetchRecorded, run } from "./research-source.mjs";

import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** PD-3: the one variable that turns the seam on (shared with vendor-skill.mjs). */
export const FIXTURES_ENV = "ENGINEERING_SETUP_FIXTURES";
export const CATEGORIES = Object.freeze(["a", "b", "c", "d"]);

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v) => typeof v === "string" && v.trim() !== "";

export class SeamError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const fail = (code, message) => {
  throw new SeamError(code, message);
};

/** The fixture directory, or null when the seam is off. */
export function seamDir(env = process.env) {
  const v = env[FIXTURES_ENV];
  return isText(v) ? v : null;
}

/** Reads every <dir>/research/*.json. Returns { entries: [{ file, technology, category, results }], diagnostics }. */
export function loadFixtures(dir) {
  const researchDir = join(dir, "research");
  const diagnostics = [];
  let names;
  try {
    names = readdirSync(researchDir).filter((n) => n.endsWith(".json")).sort();
  } catch (err) {
    return { entries: [], diagnostics: [{ file: "research/", message: `cannot list the fixture directory (${err.code || err.message})` }] };
  }
  const entries = [];
  for (const name of names) {
    const file = `research/${name}`;
    const path = join(researchDir, name);
    try {
      if (!statSync(path).isFile()) continue;
    } catch {
      continue;
    }
    let data;
    try {
      data = JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
    } catch (err) {
      diagnostics.push({ file, message: `not valid JSON (${err.message})` });
      continue;
    }
    if (!isObject(data) || !isText(data.technology) || !CATEGORIES.includes(data.category) || !Array.isArray(data.results)) {
      diagnostics.push({ file, message: "needs { technology: string, category: \"a\"|\"b\"|\"c\"|\"d\", results: [] }" });
      continue;
    }
    const results = [];
    data.results.forEach((r, i) => {
      if (!isObject(r) || !isText(r.url)) {
        diagnostics.push({ file, message: `results[${i}] has no url; skipped` });
        return;
      }
      results.push(r);
    });
    entries.push({ file, technology: data.technology.trim(), category: data.category, results });
  }
  return { entries, diagnostics };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when `technology` appears in `query` as a whole word or phrase, ignoring case. */
export function mentions(query, technology) {
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(technology)}($|[^\\p{L}\\p{N}])`, "iu");
  return re.test(query);
}

const field = (r, key) => (r[key] === undefined ? null : r[key]);
const summary = (entry, r) => ({
  url: r.url,
  title: field(r, "title"),
  publisher: field(r, "publisher"),
  updated: field(r, "updated"),
  targets: field(r, "targets"),
  license: field(r, "license"),
  snippet: field(r, "snippet"),
  technology: entry.technology,
  category: entry.category,
});

export function search(entries, query) {
  const categories = Object.fromEntries(CATEGORIES.map((c) => [c, []]));
  for (const entry of entries) {
    if (!mentions(query, entry.technology)) continue;
    for (const r of entry.results) categories[entry.category].push(summary(entry, r));
  }
  return categories;
}

export function fetchRecorded(entries, url) {
  for (const entry of entries) {
    const r = entry.results.find((x) => x.url === url);
    if (!r) continue;
    if (typeof r.content !== "string") fail("no-content", `the recorded result for ${JSON.stringify(url)} has no content`);
    const { snippet, ...rest } = summary(entry, r);
    return { ...rest, content: r.content };
  }
  return fail("not-recorded", `no recorded result has the url ${JSON.stringify(url)}`);
}

/** Runs one CLI invocation. Returns { result, exitCode }; never throws. */
export function run(argv, env = process.env) {
  const [command, ...rest] = argv;
  try {
    if (command === "status") {
      if (rest.length > 0) fail("usage", "status takes no arguments");
      return { result: { ok: true, command, seam: seamDir(env) !== null, script: fileURLToPath(import.meta.url) }, exitCode: 0 };
    }
    if (command !== "search" && command !== "fetch") {
      fail("usage", `unknown subcommand ${JSON.stringify(command ?? "")}; one of status, search, fetch`);
    }
    if (rest.length !== 1 || !isText(rest[0])) fail("usage", `${command} takes one non-empty argument`);
    const dir = seamDir(env);
    if (dir === null) fail("no-seam", `${FIXTURES_ENV} is not set: there are no recorded results; use the normal research sources`);
    const { entries, diagnostics } = loadFixtures(dir);
    if (command === "search") {
      return { result: { ok: true, command, query: rest[0], categories: search(entries, rest[0]), diagnostics }, exitCode: 0 };
    }
    return { result: { ok: true, command, ...fetchRecorded(entries, rest[0]) }, exitCode: 0 };
  } catch (err) {
    const code = err instanceof SeamError ? err.code : "internal";
    return { result: { ok: false, command: command ?? null, code, message: err.message }, exitCode: 1 };
  }
}

const isMain = (() => {
  try {
    return realpathSync(process.argv[1] || "") === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  const { result, exitCode } = run(process.argv.slice(2));
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = exitCode;
}
