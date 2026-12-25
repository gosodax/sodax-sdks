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
      .map(match => ({ id: id.replaceAll('*', match), file: resolve(packageDir, before + match + after) }))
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

/**
 * The recorded text of a package: the names each entry point exports, then every declaration those names lead to.
 * An unexported type that an export refers to is included, because changing it changes the export.
 * Left out on purpose: private class members, and the values of token tables and ABIs, which change with every listing.
 */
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
  const checker = program.getTypeChecker();
  const isOwnFile = ({ fileName }) =>
    fileName.startsWith(resolve(packageDir) + sep) && !fileName.includes('/node_modules/');
  const api = { ts, checker, isOwn: node => isOwnFile(node.getSourceFile()), roots: new Set(), names: new Map() };

  const modules = entries.map(({ id, file }) => {
    const source = program.getSourceFile(file);
    if (!source) throw new Error(`${id}: ${file} is missing. Build the packages first.`);
    return { id, module: checker.getSymbolAtLocation(source) };
  });
  for (const { module } of modules) if (module) collectRoots(api, module);
  const globals = program
    .getSourceFiles()
    .filter(isOwnFile)
    .flatMap(({ statements }) => statements.filter(statement => isAugmentation(ts, statement)));
  const symbols = reachableSymbols(api, globals);
  nameApart(api, symbols);

  const sections = modules.map(({ id, module }) => section(id, module ? describeExports(api, module) : []));
  const declarations = describeDeclarations(api, globals, symbols, bundledDeclarations(ts, packageDir));
  return [HEADER, ...sections, section('declarations', declarations)].join('\n\n').concat('\n');
}

const section = (title, lines) => `// === ${title} ===\n\n${[...new Set(lines.map(withoutSuffix))].sort().join('\n')}`;

/** `declare global` and `declare module 'x'` change types in the consumer's project without being exported. */
const isAugmentation = (ts, statement) =>
  ts.isModuleDeclaration(statement) &&
  (ts.isStringLiteral(statement.name) || (statement.flags & ts.NodeFlags.GlobalAugmentation) !== 0);

const isAlias = (ts, symbol) => (symbol.flags & ts.SymbolFlags.Alias) !== 0;

const targetOf = ({ ts, checker }, symbol) => (isAlias(ts, symbol) ? checker.getAliasedSymbol(symbol) : symbol);

/** Adds the package's own symbols that a module exports to `api.roots`. */
function collectRoots(api, module) {
  for (const symbol of api.checker.getExportsOfModule(module)) {
    const original = targetOf(api, symbol);
    if (!original.declarations?.some(api.isOwn) || api.roots.has(original)) continue;
    api.roots.add(original);
    if (original.declarations.some(api.ts.isSourceFile)) collectRoots(api, original);
  }
}

/** One line per name that a module exports. */
function describeExports(api, module) {
  const { ts, checker, isOwn } = api;
  const stars = module.declarations.filter(ts.isSourceFile).flatMap(source => externalStarExports(ts, checker, source));
  const fromStars = new Map(
    stars
      .flatMap(({ moduleSpecifier }) => checker.getExportsOfModule(checker.getSymbolAtLocation(moduleSpecifier)))
      .map(symbol => [symbol.name, targetOf(api, symbol)]),
  );
  const lines = stars.map(
    ({ moduleSpecifier, isTypeOnly }) => `export ${isTypeOnly ? 'type ' : ''}* from '${moduleSpecifier.text}';`,
  );
  for (const symbol of checker.getExportsOfModule(module)) {
    const original = targetOf(api, symbol);
    if (fromStars.get(symbol.name) === original) continue;
    const { typeOnly, imported } = followAlias(ts, checker, symbol);
    const kind = typeOnly && original.flags & ts.SymbolFlags.Value ? 'export type' : 'export';
    if (original.declarations?.some(isOwn)) {
      lines.push(describeExport(api, kind, symbol, original));
    } else if (imported) {
      lines.push(`${kind} { ${renamed(imported.name, symbol.name)} } from '${imported.from}';`);
    } else {
      throw new Error(`Cannot tell which package ${symbol.name} comes from.`);
    }
  }
  return lines;
}

const renamed = (from, to) => (withoutSuffix(from) === withoutSuffix(to) ? to : `${from} as ${to}`);

function describeExport(api, kind, symbol, original) {
  if (!original.declarations.some(api.ts.isSourceFile)) {
    return `${kind} { ${renamed(api.names.get(original) ?? original.name, symbol.name)} };`;
  }
  const members = describeExports(api, original).sort();
  return `${kind} * as ${symbol.name} {\n${members.map(line => `    ${line}`).join('\n')}\n}`;
}

/** Whether an export passes through a type-only import or export, and the other package it is imported from, if any. */
function followAlias(ts, checker, symbol) {
  let typeOnly = false;
  for (let current = symbol; current && isAlias(ts, current); current = checker.getImmediateAliasedSymbol(current)) {
    const declaration = current.declarations[0];
    typeOnly ||= ts.isTypeOnlyImportOrExportDeclaration(declaration);
    const from = ts.findAncestor(declaration, node => node.moduleSpecifier !== undefined)?.moduleSpecifier.text;
    if (from && !from.startsWith('.')) return { typeOnly, imported: { name: importedName(ts, declaration), from } };
  }
  return { typeOnly };
}

function importedName(ts, declaration) {
  if (ts.isImportClause(declaration)) return 'default';
  if (ts.isNamespaceImport(declaration) || ts.isNamespaceExport(declaration)) return '*';
  return (declaration.propertyName ?? declaration.name).text;
}

const ownStatements = ({ ts, isOwn }, symbol) => [
  ...new Set(
    symbol.declarations
      .filter(isOwn)
      .map(node => topLevelStatement(ts, node))
      .filter(statement => statement !== undefined),
  ),
];

/** The package's own top-level symbols that the exports and the global augmentations lead to. */
function reachableSymbols(api, globals) {
  const symbols = new Set(api.roots);
  const follow = statement => {
    for (const symbol of describeStatement(api.ts, statement, api).used) {
      const original = targetOf(api, symbol);
      if (original.declarations && ownStatements(api, original).length > 0) symbols.add(original);
    }
  };
  globals.forEach(follow);
  // A Set also visits what is added to it on the way.
  for (const symbol of symbols) ownStatements(api, symbol).forEach(follow);
  return symbols;
}

const plainText = (api, symbol) =>
  ownStatements(api, symbol)
    .map(statement => withoutSuffix(describeStatement(api.ts, statement).text))
    .join('\n');

/** Numbers different declarations that share a name by their text, because the bundler's own numbers are not stable. */
function nameApart(api, symbols) {
  const byName = Map.groupBy(symbols, ({ name }) => withoutSuffix(name));
  for (const [name, namesakes] of byName) {
    if (namesakes.length === 1) continue;
    const texts = [...new Set(namesakes.map(symbol => plainText(api, symbol)))].sort();
    for (const symbol of namesakes) {
      const index = texts.indexOf(plainText(api, symbol));
      if (index > 0) api.names.set(symbol, `${name}_${index + 1}`);
    }
  }
}

function describeDeclarations(api, globals, symbols, bundled) {
  const describe = statement => describeStatement(api.ts, statement, api).text;
  // A change to a type of a bundled private package already shows in this repository, so its name is enough.
  const isBundled = symbol =>
    ownStatements(api, symbol).every(node => bundled.has(withoutSuffix(describeStatement(api.ts, node).text)));
  const recorded = [...symbols].filter(symbol => api.roots.has(symbol) || !isBundled(symbol));
  // One entry per symbol keeps overloads in order: TypeScript picks the first that matches.
  const declarations = recorded.map(symbol => ownStatements(api, symbol).map(describe).join('\n'));
  return [...globals.map(describe), ...declarations].filter(text => text !== '');
}

/** The bundler numbers names that clash (`Asset$1`), and unrelated changes renumber them. */
const withoutSuffix = text => text.replace(/(?<=\w)\$\d+\b/g, '');

/** The `export * from` another package, also in the package's own files that `source` re-exports. */
function externalStarExports(ts, checker, source, visited = new Set()) {
  if (visited.has(source)) return [];
  visited.add(source);
  return source.statements.flatMap(statement => {
    if (!ts.isExportDeclaration(statement) || statement.exportClause || !statement.moduleSpecifier) return [];
    if (!statement.moduleSpecifier.text.startsWith('.')) return [statement];
    const file = checker.getSymbolAtLocation(statement.moduleSpecifier)?.valueDeclaration;
    return file ? externalStarExports(ts, checker, file, visited) : [];
  });
}

function topLevelStatement(ts, declaration) {
  if (ts.isSourceFile(declaration)) return undefined;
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
  return ts.isLiteralTypeNode(type);
}

/** The type of a constant declared by its value. A release changes the values of the version constants, not their type. */
function initializerType({ factory, SyntaxKind, isStringLiteral }, { name, initializer }) {
  if (!name.text.endsWith('_VERSION')) return factory.createLiteralTypeNode(initializer);
  return factory.createKeywordTypeNode(
    isStringLiteral(initializer) ? SyntaxKind.StringKeyword : SyntaxKind.NumberKeyword,
  );
}

/** TypeScript numbers inferred parameters across a file (`value_2`), so an unrelated change renumbers them. */
function parameterName(ts, symbol) {
  const declaration = symbol.declarations?.[0];
  if (!declaration || !(ts.isParameter(declaration) || ts.isTypeParameterDeclaration(declaration))) return undefined;
  return symbol.name.replace(/_\d+$/, '');
}

/** How a declaration refers to `symbol`: with its package when imported, so that equal names stay apart. */
function referenceName({ ts, checker, names }, node, symbol) {
  const declaration = isAlias(ts, symbol) ? symbol.declarations?.[0] : undefined;
  if (declaration?.getSourceFile() === node.getSourceFile()) {
    const { imported } = followAlias(ts, checker, symbol);
    if (imported) return `import('${imported.from}')${imported.name === '*' ? '' : `.${imported.name}`}`;
  }
  return names.get(targetOf({ ts, checker }, symbol));
}

/**
 * The text of a declaration without comments, private members and data, and the symbols that text refers to.
 * Without `api` it only reads the syntax: names stay as they are written and no symbols are returned.
 */
function describeStatement(ts, statement, api) {
  const { factory } = ts;
  const used = [];
  // `level` counts the object types between a constant and a node. It is undefined where the node is part of a type.
  const visitor = (context, level) => node => {
    if (node.kind === ts.SyntaxKind.ExportKeyword || node.kind === ts.SyntaxKind.DeclareKeyword) return undefined;
    if (ts.isClassElement(node) && isHidden(ts, node)) return undefined;
    const collapsible = level > 0 || ts.isTupleTypeNode(node);
    if (level !== undefined && collapsible && isTable(ts, node)) return factory.createTypeReferenceNode('Data');
    if (level !== undefined && ts.isVariableDeclaration(node) && node.initializer) {
      return factory.createVariableDeclaration(node.name, undefined, initializerType(ts, node));
    }
    if (api && ts.isExportSpecifier(node)) {
      const symbol = api.checker.getExportSpecifierLocalTargetSymbol(node);
      if (symbol) used.push(symbol);
      return node;
    }
    if (api && ts.isIdentifier(node)) {
      const symbol = api.checker.getSymbolAtLocation(node);
      if (symbol && node.parent.name !== node) used.push(symbol);
      const name = symbol && (parameterName(ts, symbol) ?? referenceName(api, node, symbol));
      return name ? factory.createIdentifier(name) : node;
    }
    return ts.visitEachChild(node, visitor(context, nextLevel(ts, node, level)), context);
  };
  const { transformed } = ts.transform(statement, [
    context => root => ts.visitNode(root, visitor(context, ts.isVariableStatement(statement) ? 0 : undefined)),
  ]);
  const printer = ts.createPrinter({ removeComments: true });
  return { text: printer.printNode(ts.EmitHint.Unspecified, transformed[0], statement.getSourceFile()), used };
}

/** A tuple of plain literals is left as it is, because union types are derived from it. */
const isTable = (ts, node) =>
  (ts.isTypeLiteralNode(node) || (ts.isTupleTypeNode(node) && !node.elements.every(ts.isLiteralTypeNode))) &&
  isData(ts, node);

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
