// Post-build gate: what an import loads.
//   1. the main entry and the files it imports statically hold the entry of no chain type and no feature;
//   2. each chain and feature path holds its own entry and no other;
//   3. Node, importing the main entry and then one chain path, loads the files 1 and 2 read and no other: nothing
//      of the package is loaded on demand behind an import;
//   4. a bundler may drop each entry: an app that imports a path for one helper must not carry the entry, which
//      holds the whole service.
// An entry is recognised by its marker, the string `new Sodax` checks on each value it is handed.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MARKER_PREFIX = { chains: 'sodax:chain:', features: 'sodax:feature:' };

/** The relative files a built module imports or re-exports with a static statement. An `import()` is not one. */
export function staticImports(ts, file, text) {
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  return tree.statements
    .filter(statement => ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))
    .map(statement => statement.moduleSpecifier?.text)
    .filter(specifier => specifier?.startsWith('.'))
    .map(specifier => path.join(path.dirname(file), specifier));
}

/** `entry` and every file it reaches through static imports. `read` gives the text of a file. */
export function reachedFrom(ts, read, entry) {
  const reached = new Set();
  const pending = [path.normalize(entry)];
  for (let file = pending.pop(); file; file = pending.pop()) {
    if (reached.has(file)) continue;
    reached.add(file);
    pending.push(...staticImports(ts, file, read(file)));
  }
  return reached;
}

/** The markers that the text of `files` holds. A marker that only starts a longer one does not count. */
export function markersIn(read, files, markers) {
  const holds = marker => [...files].some(file => new RegExp(`${marker}(?![\\w-])`).test(read(file)));
  return markers.filter(holds);
}

const DROPPABLE = /=\s*(?:\/\* @__PURE__ \*\/ \w+\(\{|\{)$/;

/** The markers in `text` of entries a bundler may drop when nothing uses them: an object literal, or a call marked pure. */
export function droppableEntries(text) {
  return [...text.matchAll(/^(.*)\n\s*marker: "(sodax:(?:chain|feature):\w+)"/gm)]
    .filter(([, opening]) => DROPPABLE.test(opening))
    .map(([, , marker]) => marker);
}

function main() {
  const ts = createRequire(import.meta.url)('typescript');
  const texts = new Map();
  const read = file => texts.get(file) ?? texts.set(file, readFileSync(file, 'utf8')).get(file);
  const paths = Object.entries(MARKER_PREFIX).flatMap(([kind, prefix]) =>
    readdirSync(`src/${kind}`, { withFileTypes: true })
      .filter(folder => folder.isDirectory())
      .map(({ name }) => ({ file: `dist/${kind}/${name}/index.mjs`, marker: `${prefix}${name}` })),
  );
  const markers = paths.map(each => each.marker);
  const violations = [];

  const core = reachedFrom(ts, read, 'dist/index.mjs');
  for (const marker of markersIn(read, core, markers)) violations.push(`the main entry holds the entry ${marker}`);
  for (const { file, marker } of paths) {
    const reached = reachedFrom(ts, read, file);
    const held = markersIn(read, reached, markers);
    if (!held.includes(marker)) violations.push(`${file} does not hold its entry ${marker}`);
    else if (![...reached].some(each => droppableEntries(read(each)).includes(marker))) {
      violations.push(`${file}: a bundler cannot drop the entry ${marker}. Create it with chainEntry or featureEntry, or as an object literal`);
    }
    for (const other of held.filter(each => each !== marker)) violations.push(`${file} holds the entry ${other}`);
  }

  const [chainPath] = paths;
  const expected = new Set([...core, ...reachedFrom(ts, read, chainPath.file)]);
  const lister = fileURLToPath(new URL('./list-loaded-files.mjs', import.meta.url));
  const loaded = JSON.parse(execFileSync(process.execPath, [lister, 'dist/index.mjs', chainPath.file], { encoding: 'utf8' }))
    .map(url => path.relative(process.cwd(), fileURLToPath(url)))
    .filter(file => file.startsWith(`dist${path.sep}`));
  for (const file of loaded.filter(each => !expected.has(each))) {
    violations.push(`Node loads ${file} for the main entry and ${chainPath.file}, and no static import leads to it`);
  }

  if (violations.length > 0) {
    console.error(`check-dist-loads: ${violations.length} violation(s)\n${violations.map(line => `  ${line}`).join('\n')}`);
    process.exit(1);
  }
  console.log(
    `check-dist-loads: the main entry loads ${core.size} files and no chain type or feature, each of the ${paths.length} paths holds its own entry alone and droppable, and Node loads ${loaded.length} files for the main entry with ${chainPath.file}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
