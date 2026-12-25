import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Gate: each published package records its public API in `public-api.txt`, so a pull request shows every change to it.
// Reads the built declarations. `--write` updates the records.

const RECORD = 'public-api.txt';
const HEADER = '// Public API of this package, recorded from its build. Update with `pnpm update:api`.';

/** The declaration file of each public entry point, by import path. Expands one `*` per subpath, as Node does. */
export function findEntries(packageDir) {
  const { name, exports = {} } = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
  return Object.entries(exports).flatMap(([subpath, target]) => {
    if (!target.types) return [];
    const [before, after] = target.types.split('*');
    const id = name + subpath.slice(1);
    if (after === undefined) return [{ id, file: resolve(packageDir, before) }];
    return readdirSync(join(packageDir, before))
      .sort()
      .map(match => ({ id: id.replace('*', match), file: resolve(packageDir, before + match + after) }))
      .filter(({ file }) => existsSync(file));
  });
}

/** Names of the types that a package's bundled private packages declare. */
function bundledTypeNames(ts, packageDir) {
  const { devDependencies = {} } = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
  const names = new Set();
  for (const dependency of Object.keys(devDependencies).filter(name => /^@sodax\/.+-sdk$/.test(name))) {
    const dist = join(packageDir, 'node_modules', dependency, 'dist');
    for (const file of readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter(path => path.endsWith('.d.ts'))) {
      const source = ts.createSourceFile(file, readFileSync(join(dist, file), 'utf8'), ts.ScriptTarget.Latest);
      for (const statement of source.statements) {
        const declarations = ts.isVariableStatement(statement) ? statement.declarationList.declarations : [statement];
        for (const { name } of declarations) if (name) names.add(name.text);
      }
    }
  }
  return names;
}

/** The recorded text of every entry point of a package. */
export function describePackage(ts, packageDir) {
  const entries = findEntries(packageDir);
  const program = ts.createProgram(
    entries.map(({ file }) => file),
    {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      jsx: ts.JsxEmit.ReactJSX,
      skipLibCheck: true,
      types: [],
    },
  );
  const bundled = bundledTypeNames(ts, packageDir);
  const sections = entries.map(({ id, file }) => {
    const source = program.getSourceFile(file);
    if (!source) throw new Error(`${id}: ${file} is missing. Build the packages first.`);
    return `// === ${id} ===\n\n${describeEntry(ts, program.getTypeChecker(), source, packageDir, bundled)}`;
  });
  return `${HEADER}\n\n${sections.join('\n')}`;
}

function describeEntry(ts, checker, source, packageDir, bundled) {
  const module = checker.getSymbolAtLocation(source);
  if (!module) return '';
  const own = declaration => {
    const { fileName } = declaration.getSourceFile();
    return fileName.startsWith(resolve(packageDir) + sep) && !fileName.includes('/node_modules/');
  };
  const target = symbol => (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);

  const wholeModules = externalStarExports(ts, checker, source);
  const fromWholeModules = new Set(
    wholeModules.flatMap(specifier => checker.getExportsOfModule(checker.getSymbolAtLocation(specifier)).map(target)),
  );
  const lines = new Set(wholeModules.map(specifier => `export * from '${specifier.text}';`));

  const exported = new Set();
  const pending = [];
  for (const symbol of checker.getExportsOfModule(module)) {
    const original = target(symbol);
    if (original.declarations?.some(own)) {
      exported.add(original);
      pending.push(original);
      if (symbol.name !== original.name) lines.add(`export { ${original.name} as ${symbol.name} };`);
    } else if (!fromWholeModules.has(original)) {
      lines.add(`export { ${symbol.name} } from '${importedFrom(ts, checker, symbol)}';`);
    }
  }

  // An unexported type that an export refers to is public too: changing it changes the export. Types of the bundled
  // private packages are recorded by name only, because a change to them already shows in this repository.
  const seen = new Set(pending);
  for (const symbol of pending) {
    for (const statement of new Set(symbol.declarations.filter(own).map(node => topLevelStatement(ts, node)))) {
      if (!statement) continue;
      const { text, used } = describeStatement(ts, checker, statement);
      lines.add(`${exported.has(symbol) ? 'export ' : ''}${text}`);
      for (const reference of used.map(target)) {
        if (seen.has(reference) || bundled.has(withoutSuffix(reference.name))) continue;
        if (!reference.declarations?.some(node => own(node) && topLevelStatement(ts, node))) continue;
        seen.add(reference);
        pending.push(reference);
      }
    }
  }
  return `${[...new Set([...lines].map(withoutSuffix))].sort().join('\n')}\n`;
}

/** The bundler numbers names that clash (`Asset$1`), and unrelated changes renumber them. */
const withoutSuffix = text => text.replace(/(?<=\w)\$\d+\b/g, '');

/** Specifiers of `export * from` another package, including those in the package's own files that `source` re-exports. */
function externalStarExports(ts, checker, source, visited = new Set()) {
  if (visited.has(source)) return [];
  visited.add(source);
  return source.statements.flatMap(statement => {
    if (!ts.isExportDeclaration(statement) || statement.exportClause || !statement.moduleSpecifier) return [];
    if (!statement.moduleSpecifier.text.startsWith('.')) return [statement.moduleSpecifier];
    const file = checker.getSymbolAtLocation(statement.moduleSpecifier)?.valueDeclaration;
    return file ? externalStarExports(ts, checker, file, visited) : [];
  });
}

/** The package that `symbol` is re-exported from. */
function importedFrom(ts, checker, symbol) {
  for (let current = symbol; current; current = checker.getImmediateAliasedSymbol(current)) {
    const declaration = current.declarations?.[0];
    const statement = declaration && ts.findAncestor(declaration, node => node.moduleSpecifier !== undefined);
    if (statement && !statement.moduleSpecifier.text.startsWith('.')) return statement.moduleSpecifier.text;
    if (!(current.flags & ts.SymbolFlags.Alias)) break;
  }
  throw new Error(`Cannot tell which package ${symbol.name} comes from.`);
}

function topLevelStatement(ts, declaration) {
  const statement = ts.findAncestor(declaration, node => ts.isSourceFile(node.parent));
  const declares = statement === declaration || (statement && ts.isVariableStatement(statement));
  return declares && !ts.isImportDeclaration(statement) ? statement : undefined;
}

const isPrivate = (ts, member) =>
  (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Private) !== 0 ||
  (member.name !== undefined && ts.isPrivateIdentifier(member.name));

/** The text of a declaration without comments, private members and data, and the symbols that text refers to. */
function describeStatement(ts, checker, statement) {
  const { factory } = ts;
  const constant = ts.isVariableStatement(statement);
  const used = [];
  const { transformed } = ts.transform(statement, [
    context => root => {
      const visit = depth => node => {
        if (node.kind === ts.SyntaxKind.ExportKeyword || node.kind === ts.SyntaxKind.DeclareKeyword) return undefined;
        if (ts.isClassElement(node) && isPrivate(ts, node)) return undefined;
        // Constants such as token tables and contract ABIs are data below their first level of keys.
        const data = ts.isTupleTypeNode(node) || (ts.isTypeLiteralNode(node) && depth > 0);
        if (constant && data) return factory.createTypeReferenceNode('Data');
        // A literal such as the package version is a value, not a type.
        if (constant && ts.isVariableDeclaration(node) && node.initializer) {
          const type = ts.isNumericLiteral(node.initializer) ? 'number' : 'string';
          return factory.createVariableDeclaration(node.name, undefined, factory.createTypeReferenceNode(type));
        }
        if (ts.isIdentifier(node) && node.parent.name !== node) {
          const symbol = checker.getSymbolAtLocation(node);
          if (symbol) used.push(symbol);
        }
        return ts.visitEachChild(node, visit(ts.isTypeLiteralNode(node) ? depth + 1 : depth), context);
      };
      return ts.visitNode(root, visit(0));
    },
  ]);
  const printer = ts.createPrinter({ removeComments: true });
  return { text: printer.printNode(ts.EmitHint.Unspecified, transformed[0], statement.getSourceFile()), used };
}

/** Lines only in the record (`-`) and only in the build (`+`), enough to name what changed. */
export function changedLines(recorded, built) {
  const before = new Set(recorded.split('\n'));
  const after = new Set(built.split('\n'));
  return [
    ...[...before].filter(line => !after.has(line)).map(line => `- ${line}`),
    ...[...after].filter(line => !before.has(line)).map(line => `+ ${line}`),
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const packagesDir = fileURLToPath(new URL('../packages/', import.meta.url));
  // The root has no TypeScript of its own; every package that is built has it.
  const ts = createRequire(join(packagesDir, 'sdk/package.json'))('typescript');
  const write = process.argv.includes('--write');
  let failed = false;
  const packages = readdirSync(packagesDir).filter(name => existsSync(join(packagesDir, name, 'package.json')));
  for (const name of packages) {
    const packageDir = join(packagesDir, name);
    const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
    if (manifest.private || findEntries(packageDir).length === 0) continue;
    const built = describePackage(ts, packageDir);
    const recordPath = join(packageDir, RECORD);
    if (write) {
      writeFileSync(recordPath, built);
      continue;
    }
    const recorded = existsSync(recordPath) ? readFileSync(recordPath, 'utf8') : '';
    if (recorded === built) continue;
    failed = true;
    const changes = changedLines(recorded, built);
    console.error(`check-public-api: the public API of ${manifest.name} differs from packages/${name}/${RECORD}:`);
    for (const line of changes.slice(0, 40)) console.error(`  ${line}`);
    if (changes.length > 40) console.error(`  … and ${changes.length - 40} more lines`);
  }
  if (failed) {
    console.error('If the change is intended, run `pnpm update:api` and commit the result.');
    process.exit(1);
  }
}
