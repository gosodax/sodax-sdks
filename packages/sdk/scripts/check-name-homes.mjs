// Post-build gate: a run-time name has one import home.
//   1. every chain and feature path exports its entry, the object `@sodax/sdk/all` lists;
//   2. no name is exported from two of: the main entry, a chain path, a feature path;
//   3. the migration guide's table of moved names holds every run-time name the v2 main entry exported that a path
//      exports now, and its list of removed names holds every v2 name that is exported from nowhere.
// A v2 name that goes missing therefore fails the build until the guide lists it. `--write` rewrites both.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { listTypeNames } from './list-entry-exports.mjs';

const MAIN = '@sodax/sdk';
const TABLES_HEADING = '### Moved names';
const code = names => names.map(name => `\`${name}\``).join(', ');

/** The names exported from more than one place. `homes` maps a place, such as `@sodax/sdk/chains/evm`, to its names. */
export function findSharedNames(homes) {
  const places = new Map();
  for (const [place, names] of Object.entries(homes)) {
    for (const name of names) places.set(name, [...(places.get(name) ?? []), place]);
  }
  return [...places]
    .filter(([, exportedFrom]) => exportedFrom.length > 1)
    .map(([name, exportedFrom]) => `\`${name}\` is exported from ${exportedFrom.join(' and ')}`);
}

/** Where the names of the v2 main entry are now: on a path, or nowhere. A class counts once, as a run-time name. */
export function accountForV2({ v2, homes, mainTypes }) {
  const paths = Object.entries(homes).filter(([place]) => place !== MAIN);
  const moved = paths
    .map(([place, names]) => [place, names.filter(name => v2.values.includes(name)).sort()])
    .filter(([, names]) => names.length > 0);
  const exported = new Set(Object.values(homes).flat());
  const removedValues = v2.values.filter(name => !exported.has(name));
  const removedTypes = v2.types.filter(name => !mainTypes.includes(name) && !removedValues.includes(name));
  return { moved, removedValues, removedTypes };
}

export function renderTables({ moved, removedValues, removedTypes }) {
  return [
    TABLES_HEADING,
    '',
    `The ${moved.reduce((count, [, names]) => count + names.length, 0)} run-time names that moved, by the path to import them from. The build writes this table and the list below it, and fails when they differ from what it exports.`,
    '',
    '| Import from | Names |',
    '| --- | --- |',
    ...moved.map(([place, names]) => `| \`${place}\` | ${code(names)} |`),
    '',
    '### Removed names',
    '',
    'The v2 main entry exported these names, and v3 exports them from nowhere. Each went with what it belonged to, which the sections of this guide describe: ICON and BALN migration, the Bitcoin trading wallet, and the options that moved onto the entries.',
    '',
    `- Run-time names: ${code(removedValues)}`,
    `- Types: ${code(removedTypes)}`,
    '',
  ].join('\n');
}

/** The guide with its two generated lists replaced. They run from their heading to the next section. */
export function replaceTables(guide, tables) {
  const start = guide.indexOf(`${TABLES_HEADING}\n`);
  if (start < 0) throw new Error(`the migration guide has no "${TABLES_HEADING}" section`);
  const next = guide.indexOf('\n## ', start);
  return `${guide.slice(0, start)}${tables}${next < 0 ? '' : guide.slice(next)}`;
}

async function main() {
  const load = file => import(pathToFileURL(file).href);
  const ts = createRequire(import.meta.url)('typescript');
  const all = await load('dist/all.mjs');
  const homes = { [MAIN]: Object.keys(await load('dist/index.mjs')) };
  const violations = [];

  for (const [kind, record] of Object.entries({ chains: all.chains, features: all.features })) {
    const folders = readdirSync(`src/${kind}`, { withFileTypes: true }).filter(folder => folder.isDirectory());
    for (const { name } of folders) {
      const exported = await load(`dist/${kind}/${name}/index.mjs`);
      homes[`${MAIN}/${kind}/${name}`] = Object.keys(exported);
      if (!exported[name] || exported[name] !== record[name]) {
        violations.push(`${MAIN}/${kind}/${name} does not export the entry \`${name}\``);
      }
    }
  }
  violations.push(...findSharedNames(homes));

  const guideFile = 'docs/MIGRATION_V2_TO_V3.md';
  const guide = readFileSync(guideFile, 'utf8');
  const v2 = JSON.parse(readFileSync('scripts/v2-main-entry-exports.json', 'utf8'));
  const account = accountForV2({ v2, homes, mainTypes: listTypeNames(ts, 'dist/index.d.ts') });
  const expected = replaceTables(guide, renderTables(account));
  if (process.argv.includes('--write')) writeFileSync(guideFile, expected);
  else if (expected !== guide) {
    violations.push(`${guideFile} does not list what the build exports: run \`node scripts/check-name-homes.mjs --write\``);
  }

  if (violations.length > 0) {
    console.error(`check-name-homes: ${violations.length} violation(s)\n${violations.map(line => `  ${line}`).join('\n')}`);
    process.exit(1);
  }
  const movedCount = account.moved.reduce((count, [, names]) => count + names.length, 0);
  console.log(
    `check-name-homes: ${Object.keys(homes).length - 1} paths export their entry, no name has two homes, and of the v2 main entry's names ${movedCount} moved to a path and ${account.removedValues.length + account.removedTypes.length} are removed, as the migration guide lists`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
