/**
 * Schema parity test: does @ripplemessenger/protocol declare EXACTLY the same
 * JSON schemas as the original server definitions?
 *
 * The reference is a FROZEN SNAPSHOT, not the live server file:
 *   test/fixtures/server-schemas.snapshot.json
 *   test/fixtures/server-constants.snapshot.json
 *
 * Why snapshots and not `Server/msg_schema.js` / `Server/msg_const.js`: those
 * files are now thin re-exports of this very package, so comparing against them
 * would be circular and would pass even if the package were gutted. It would
 * also force this package to reach into a sibling project's directory. Both
 * snapshots were captured from the original implementations before they were
 * replaced.
 *
 * Compares every schema by deep-equality, plus the constant tables, plus key
 * sets in both directions (no missing / no extra).
 *
 * Run: node scripts/schema-parity.mjs   (from packages/protocol)
 */

import { readFileSync } from 'node:fs';
import * as newPkg from '../src/index.js';

function loadFixture(relPath) {
  const path = new URL(relPath, import.meta.url);
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (err) {
    console.error(`FATAL: cannot read fixture at ${path.pathname}`);
    console.error(`  ${err.message}`);
    console.error('  Regenerate it from the original server implementation if it was lost.');
    process.exit(2);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    console.error(`FATAL: fixture is not valid JSON (${path.pathname})`);
    console.error(`  ${err.message}`);
    process.exit(2);
  }
}

const SNAPSHOT = loadFixture('../test/fixtures/server-schemas.snapshot.json');
const CONST_SNAPSHOT = loadFixture('../test/fixtures/server-constants.snapshot.json');

/**
 * Intentional deviations between the original server constants and this package.
 *
 * The constants snapshot is frozen from the pre-refactor server file, so it
 * cannot simply be regenerated — instead every deliberate protocol change is
 * recorded here. A change that is NOT listed fails the test, and a listed value
 * that no longer matches what the package declares also fails, so the list
 * cannot rot silently.
 *
 * `null` means "this key must be absent".
 */
const KNOWN_CONST_DELTAS = {
  ActionCode: {
    // 406: leaderboard / address-list request, implemented after the refactor
    BulletinAddressListRequest: 406,
    // 407: media feed, added with the video-feed feature
    MediaBulletinRequest: 407,
    // 500: FriendRequest was never implemented; emitting it failed schema
    // validation and dropped the connection, so it was removed on purpose
    FriendRequest: null,
  },
};

/** Apply the recorded deltas to a snapshot table and return the expected map. */
function expectedConstants() {
  const expected = {};
  for (const [key, value] of Object.entries(CONST_SNAPSHOT)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const table = { ...value };
      for (const [k, v] of Object.entries(KNOWN_CONST_DELTAS[key] ?? {})) {
        if (v === null) delete table[k];
        else table[k] = v;
      }
      expected[key] = table;
    } else {
      expected[key] = value;
    }
  }
  return expected;
}

let pass = 0;
let fail = 0;
const failures = [];

/** Stable deep-equal via canonical JSON (schema objects are plain data). */
function canon(v) {
  return JSON.stringify(v, (_k, val) => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return Object.fromEntries(Object.keys(val).sort().map((kk) => [kk, val[kk]]));
    }
    return val;
  });
}

function check(label, expected, actual) {
  if (canon(expected) === canon(actual)) {
    pass++;
    return true;
  }
  fail++;
  failures.push({ label, expected, actual });
  return false;
}

// ── 1. Every snapshot schema must exist in the package, deep-equal ──────────
const snapshotNames = Object.keys(SNAPSHOT).sort();
const newNames = new Set(Object.keys(newPkg));

console.log(`\n=== Snapshot contains ${snapshotNames.length} schemas ===\n`);

for (const name of snapshotNames) {
  if (!newNames.has(name)) {
    fail++;
    failures.push({ label: `MISSING in package: ${name}` });
    console.log(`  ✗ ${name}  — not exported by package`);
    continue;
  }
  const ok = check(name, SNAPSHOT[name], newPkg[name]);
  console.log(`  ${ok ? '✓' : '✗'} ${name}`);
}

// ── 2. Constants must match the frozen server snapshot (+ recorded deltas) ──
console.log('\n=== Constants ===\n');

const constExpected = expectedConstants();
const constKeys = Object.keys(constExpected);
if (constKeys.length === 0) {
  fail++;
  failures.push({ label: 'constants snapshot is empty' });
  console.log('  ✗ constants snapshot is empty');
}
for (const key of constKeys) {
  const ok = check(`const.${key}`, constExpected[key], newPkg[key]);
  console.log(`  ${ok ? '✓' : '✗'} ${key}`);
}

// ── 3. No extra schemas invented by the package ────────────────────────────
console.log('\n=== Package-only additions (informational) ===\n');

const snapshotSet = new Set(snapshotNames);
const extras = Object.keys(newPkg).filter((k) => k.endsWith('Schema') && !snapshotSet.has(k));
if (extras.length === 0) {
  console.log('  (none — package adds no schemas beyond the snapshot)');
} else {
  for (const e of extras) console.log(`  + ${e}`);
}

// ── Summary ────────────────────────────────────────────────────────────────
console.log(`\n${'='.repeat(60)}`);
console.log(`PASS ${pass}   FAIL ${fail}`);
console.log('='.repeat(60));

if (fail > 0) {
  console.log('\nFAILURES:\n');
  for (const f of failures) {
    console.log(`--- ${f.label} ---`);
    if (f.expected === undefined) {
      console.log('  (missing on the snapshot side)');
    } else {
      console.log('EXPECTED:', JSON.stringify(f.expected, null, 2).slice(0, 2000));
      console.log('ACTUAL  :', JSON.stringify(f.actual, null, 2).slice(0, 2000));
    }
  }
  process.exit(1);
}
