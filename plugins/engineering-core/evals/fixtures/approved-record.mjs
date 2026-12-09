// Writes an approved, adopted provenance record for a skill folder a scaffold planted, with
// the real sha256 of every file in it, so `vendor-skill.mjs list` reports no `files-changed`
// for it. The record is shaped as `promote` leaves it after a real upstream check (no `seam`
// key: the skill was approved before the run). Used by fixtures/lib.sh, approved_record.
// Usage: node approved-record.mjs <skill-dir> <url> <subdir> <targets-json>
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, url, subdir, targets] = process.argv.slice(2);
const walk = (rel) => readdirSync(join(dir, rel)).sort().flatMap((n) => {
  const p = rel ? `${rel}/${n}` : n;
  return statSync(join(dir, p)).isDirectory() ? walk(p) : [p];
});
const files = walk('').filter((p) => p !== 'provenance.json').map((p) => {
  const buf = readFileSync(join(dir, p));
  return { path: p, size: buf.length, sha256: createHash('sha256').update(buf).digest('hex') };
});
const record = {
  kind: 'adopted',
  status: 'approved',
  url,
  ref: '4920485872bcac4b782cd564850e9cc232b7e571',
  subdir,
  vendoredAt: '2026-01-04T10:00:00.000Z',
  license: 'MIT',
  targets: JSON.parse(targets),
  files,
  verifiedAgainst: 'upstream',
  approvedAt: '2026-01-04T10:10:00.000Z',
};
writeFileSync(join(dir, 'provenance.json'), `${JSON.stringify(record, null, 2)}\n`);
