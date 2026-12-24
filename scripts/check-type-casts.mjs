#!/usr/bin/env node
// Ratchet on type casts in package source: Biome's `noUnsafeTypeAssertion` counts them per package, and each count
// must equal scripts/type-cast-baseline.json. A new cast fails the check; so does a removed one until the lower count
// is recorded with `--update-baseline`, which never raises a count. Tests and vendored code are not counted.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASELINE_PATH = path.join(ROOT, 'scripts', 'type-cast-baseline.json');
const RULE = 'nursery/noUnsafeTypeAssertion';

const isCountedSource = file =>
  /^packages\/[^/]+\/src\//.test(file) && !/\.test\.tsx?$/.test(file) && !/\/(test-utils|e2e-tests)\//.test(file);

/** Cast locations (`file:line`) per package, from Biome's JSON report. */
export const castsByPackage = report => {
  const casts = {};
  for (const { category, location } of report.diagnostics) {
    if (category !== `lint/${RULE}`) continue;
    const file = location.path.replaceAll('\\', '/');
    if (!isCountedSource(file)) continue;
    const pkg = file.split('/')[1];
    casts[pkg] ??= [];
    casts[pkg].push(`${file}:${location.start.line}`);
  }
  return casts;
};

const packagesIn = (...records) => [...new Set(records.flatMap(Object.keys))].sort();

/** Packages whose cast count differs from the baseline. */
export const compareToBaseline = (casts, baseline) =>
  packagesIn(casts, baseline)
    .map(pkg => ({ pkg, count: casts[pkg]?.length ?? 0, allowed: baseline[pkg] ?? 0 }))
    .filter(({ count, allowed }) => count !== allowed);

/** The baseline with every count lowered to the current one; packages without casts drop out. */
export const loweredBaseline = (casts, baseline) =>
  Object.fromEntries(
    packagesIn(baseline)
      .map(pkg => [pkg, Math.min(baseline[pkg], casts[pkg]?.length ?? 0)])
      .filter(([, count]) => count > 0),
  );

const runBiome = () => {
  const biome = path.join(ROOT, 'node_modules', '.bin', 'biome');
  const args = ['lint', 'packages', `--only=${RULE}`, '--max-diagnostics=none', '--reporter=json'];
  const { stdout, stderr, error } = spawnSync(biome, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 2 ** 28 });
  if (error) throw error;
  try {
    return JSON.parse(stdout);
  } catch {
    throw new Error(`Biome did not return a JSON report:\n${stderr || stdout}`);
  }
};

const main = () => {
  const casts = castsByPackage(runBiome());
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));

  if (process.argv.includes('--update-baseline')) {
    fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(loweredBaseline(casts, baseline), null, 2)}\n`);
  }

  const current = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
  const differences = compareToBaseline(casts, current);
  for (const { pkg, count, allowed } of differences) {
    if (count < allowed) {
      console.error(`check-type-casts: ${pkg} is down to ${count} type casts from ${allowed}. Record it:`);
      console.error('  node scripts/check-type-casts.mjs --update-baseline');
    } else {
      console.error(`check-type-casts: ${pkg} has ${count} type casts, the baseline allows ${allowed}.`);
      console.error('  Use a type guard or schema validation instead of the new cast. Casts in this package:');
      for (const location of casts[pkg]) console.error(`    ${location}`);
    }
  }
  if (differences.length > 0) process.exit(1);
  console.log('check-type-casts: every package matches its baseline');
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
