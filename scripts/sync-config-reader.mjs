#!/usr/bin/env node
// Copies the canonical config reader (scripts/lib/engineering-config.mjs) into every
// plugin that resolves config (SPEC-04 AC-11, PLAN-04 P-2).
//
//   node scripts/sync-config-reader.mjs           write the copies
//   node scripts/sync-config-reader.mjs --check   exit 1 when a copy differs or is missing

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const CANONICAL = join(REPO_ROOT, "scripts", "lib", "engineering-config.mjs");
export const COPIES = [
  join(REPO_ROOT, "plugins", "engineering-paved-path", "scripts", "engineering-config.mjs"),
  join(REPO_ROOT, "plugins", "sdd-engineering", "scripts", "engineering-config.mjs"),
  join(REPO_ROOT, "plugins", "engineering-core", "scripts", "engineering-config.mjs"),
];

const rel = (p) => p.slice(REPO_ROOT.length + 1).replace(/\\/g, "/");

function main() {
  const check = process.argv.includes("--check");
  const canonical = readFileSync(CANONICAL);
  let drift = 0;
  for (const copy of COPIES) {
    const same = existsSync(copy) && readFileSync(copy).equals(canonical);
    if (same) {
      console.log(`OK     ${rel(copy)}`);
      continue;
    }
    if (check) {
      console.error(`DRIFT  ${rel(copy)} differs from ${rel(CANONICAL)}; run npm run sync:config-reader`);
      drift++;
    } else {
      mkdirSync(dirname(copy), { recursive: true });
      writeFileSync(copy, canonical);
      console.log(`WROTE  ${rel(copy)}`);
    }
  }
  process.exitCode = drift ? 1 : 0;
}

if (resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) main();
