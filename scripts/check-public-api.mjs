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

/** The text of every declaration in a package's bundled private packages. */
function bundledDeclarations(ts, packageDir) {
  const { devDependencies = {} } = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
  const texts = new Set();
  for (const dependency of Object.keys(devDependencies).filter(name => /^@sodax\/.+-sdk$/.test(name))) {
    const dist = join(packageDir, 'node_modules', dependency, 'dist');
    const files = readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter(path => path.endsWith('.d.ts'));
    for (const file of files) {
      const content = readFileSync(join(dist, file), 'utf8');
      const { statements } = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
      for (const statement of statements) texts.add(withoutSuffix(describeStatement(ts, statement).text));
    }
  }
  return texts;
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
  const bundled = bundledDeclarations(ts, packageDir);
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
    const statements = [...new Set(symbol.declarations.filter(own).map(node => topLevelStatement(ts, node)))]
      .filter(statement => statement !== undefined)
      .map(statement => describeStatement(ts, statement, checker));
    if (!exported.has(symbol) && statements.every(({ text }) => bundled.has(withoutSuffix(text)))) continue;
    // One entry per symbol keeps overloads in order: TypeScript picks the first that matches.
    const prefix = exported.has(symbol) ? 'export ' : '';
    if (statements.length > 0) lines.add(statements.map(({ text }) => prefix + text).join('\n'));
    for (const reference of statements.flatMap(({ used }) => used).map(target)) {
      if (seen.has(reference) || !reference.declarations?.some(node => own(node) && topLevelStatement(ts, node)))
        continue;
      seen.add(reference);
      pending.push(reference);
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

/** A private constructor stays public knowledge: consumers cannot call `new`. */
const isHidden = (ts, member) =>
  (!ts.isConstructorDeclaration(member) && (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Private) !== 0) ||
  (member.name !== undefined && ts.isPrivateIdentifier(member.name));

/** Whether a type spells out plain values, as the types of token tables and contract ABIs do. */
function isData(ts, type) {
  if (ts.isTypeLiteralNode(type)) {
    return type.members.every(member => ts.isPropertySignature(member) && member.type && isData(ts, member.type));
  }
  if (ts.isTupleTypeNode(type)) return type.elements.every(element => isData(ts, element));
  if (ts.isArrayTypeNode(type)) return isData(ts, type.elementType);
  if (ts.isTypeOperatorNode(type) || ts.isParenthesizedTypeNode(type) || ts.isRestTypeNode(type))
    return isData(ts, type.type);
  if (ts.isUnionTypeNode(type)) return type.types.every(member => isData(ts, member));
  return ts.isLiteralTypeNode(type) || ts.isToken(type);
}

/** The type of a constant declared by its value, such as the package version: a new value is not a new type. */
function initializerType(ts, initializer) {
  const value = ts.isPrefixUnaryExpression(initializer) ? initializer.operand : initializer;
  if (ts.isBigIntLiteral(value)) return 'bigint';
  if (ts.isNumericLiteral(value)) return 'number';
  if (ts.isStringLiteralLike(value)) return 'string';
  throw new Error(`Cannot tell the type of ${initializer.getText()}.`);
}

/** The text of a declaration without comments, private members and data, and the symbols that text refers to. */
function describeStatement(ts, statement, checker) {
  const { factory } = ts;
  const used = [];
  // `level` counts the object types between a constant and a node. It is undefined where the node is part of a type.
  const visitor = (context, level) => node => {
    if (node.kind === ts.SyntaxKind.ExportKeyword || node.kind === ts.SyntaxKind.DeclareKeyword) return undefined;
    if (ts.isClassElement(node) && isHidden(ts, node)) return undefined;
    const collapsible = level > 0 || ts.isTupleTypeNode(node);
    if (level !== undefined && collapsible && isTable(ts, node)) return factory.createTypeReferenceNode('Data');
    if (level !== undefined && ts.isVariableDeclaration(node) && node.initializer) {
      const type = factory.createTypeReferenceNode(initializerType(ts, node.initializer));
      return factory.createVariableDeclaration(node.name, undefined, type);
    }
    if (checker && ts.isIdentifier(node) && node.parent.name !== node) {
      const symbol = checker.getSymbolAtLocation(node);
      if (symbol) used.push(symbol);
    }
    return ts.visitEachChild(node, visitor(context, nextLevel(ts, node, level)), context);
  };
  const { transformed } = ts.transform(statement, [
    context => root => ts.visitNode(root, visitor(context, ts.isVariableStatement(statement) ? 0 : undefined)),
  ]);
  const printer = ts.createPrinter({ removeComments: true });
  return { text: printer.printNode(ts.EmitHint.Unspecified, transformed[0], statement.getSourceFile()), used };
}

const isTable = (ts, node) => (ts.isTypeLiteralNode(node) || ts.isTupleTypeNode(node)) && isData(ts, node);

function nextLevel(ts, node, level) {
  if (level === undefined) return undefined;
  if (ts.isTypeLiteralNode(node)) return level + 1;
  const leadsToValue =
    ts.isVariableStatement(node) ||
    ts.isVariableDeclarationList(node) ||
    ts.isVariableDeclaration(node) ||
    ts.isPropertySignature(node) ||
    ts.isTypeOperatorNode(node);
  return leadsToValue ? level : undefined;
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
    if (changes.length === 0) console.error('  the same lines in another order');
    for (const line of changes.slice(0, 40)) console.error(`  ${line}`);
    if (changes.length > 40) console.error(`  … and ${changes.length - 40} more lines`);
  }
  if (failed) {
    console.error('If the change is intended, run `pnpm update:api` and commit the result.');
    process.exit(1);
  }
}
