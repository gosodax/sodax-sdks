#!/usr/bin/env node
// Chain-folder gate for @sodax/sdk, run from the package dir as the tail of its `checkTs` script.
// An app that leaves a chain out must be able to drop that chain's folder as a unit, so a file in
// src/chains/<family>/ may load its own family and shared code, and never another family:
//   1. no import of another family's folder or of an index that lists every family, in any form;
//   2. no path of run-time imports from a shipped file to another family through shared code.
// Core delivers to every chain type from src/delivery/, so that folder must hold no chain's code:
//   3. no import of a chain folder or of a package outside DELIVERY_PACKAGES, in any form;
//   4. no path of run-time imports from a shipped delivery file to either.
// Shared and feature code asks a chain through its contract, so outside the chain folders and delivery:
//   5. code that runs names no chain: no guard of a spoke chain type or of a non-EVM wallet, no chain key but
//      the hub's, no chain type literal and no named chain service, except the places NAMING_LIST records;
//   6. no shipped file loads a chain folder or a chain type's library at run time, except the files of src/chains
//      that put all chain types together and export them, the two files in LOADS_EVERY_CHAIN that load those,
//      and a listed place that says which chain type it loads.
// A chain type's library is a package its folder loads and SHARED_PACKAGES does not list, so:
//   7. no second chain folder loads it.
// Rules 5 to 7 read syntax and direct imports: they cannot tell a decision from a table, or see a chain
// reached through a value they do not know.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = 'src';
const CHAINS_DIR = path.join(SRC, 'chains');
const DELIVERY_DIR = path.join(SRC, 'delivery');
/** The only packages delivery may load: every app pays for them, so no chain library and no `buffer`. */
export const DELIVERY_PACKAGES = ['@scure/base', '@sodax/types', 'valibot', 'viem'];
/** The packages a chain folder may share with core or another chain folder. Any other it loads is its own library. */
export const SHARED_PACKAGES = ['@noble/hashes', '@scure/base', '@sodax/types', 'buffer', 'viem'];
/** The files that may load what src/chains puts together: the public entry, and where an instance gets its chains. */
const LOADS_EVERY_CHAIN = [
  path.join(SRC, 'index.ts'),
  path.join(SRC, 'shared', 'services', 'spoke', 'SpokeService.ts'),
];
const NAMING_LIST = path.join('scripts', 'chain-naming-exceptions.json');
const CHAIN_KEYS_SOURCE = path.join('..', 'types', 'src', 'chains', 'chain-keys.ts');
/** `HUB_CHAIN_KEY` in @sodax/types. The hub is core, so its key and its guards may be named. */
const HUB_KEY_NAME = 'SONIC_MAINNET';
const SOURCE = /\.(?:ts|tsx|mts|cts)$/;
const NOT_SHIPPED = /^(?:test-utils|e2e-tests)$/;
const TEST = /\.test\.(?:ts|tsx)$/;
const MOCK_CALLS = new Set(['mock', 'doMock', 'unmock', 'doUnmock', 'importActual', 'importMock']);

/** The family folder `file` belongs to, or undefined for a file outside src/chains/<family>/. */
export function familyOf(file) {
  const parts = path.relative(CHAINS_DIR, file).split(path.sep);
  return parts.length > 1 && parts[0] !== '..' ? parts[0] : undefined;
}

const inDelivery = file => !path.relative(DELIVERY_DIR, file).startsWith('..');

/** True for a file an app runs: not a test and not test support. */
const isShipped = file => !TEST.test(file) && !NOT_SHIPPED.test(path.relative(SRC, file).split(path.sep)[0]);

/** The package a bare specifier names: `viem/chains` is `viem`, `@scure/base/x` is `@scure/base`. */
const packageOf = specifier =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

/** What ownership is counted by: the package, or the subpath of `@sodax/libs`, which re-exports one library each. */
const libraryOf = specifier =>
  specifier.startsWith('@sodax/libs/') ? specifier.split('/').slice(0, 3).join('/') : packageOf(specifier);

/** True for the two index files that export every family. */
const listsEveryFamily = file => path.dirname(file) === CHAINS_DIR || path.dirname(file) === SRC;

/**
 * Module specifiers in `source`: imports, re-exports, `import()`, `require`, type imports and
 * `vi.*` module mocks. `runtime` is false where TypeScript erases the import.
 */
export function moduleSpecifiers(ts, file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found = [];
  const add = (literal, runtime) => {
    const line = tree.getLineAndCharacterOfPosition(literal.getStart(tree)).line + 1;
    found.push({ specifier: literal.text, line, runtime });
  };
  // Under `verbatimModuleSyntax` only a whole `import type` or `export type` is erased:
  // `import { type X } from` stays as an import that loads the module.
  const erased = statement =>
    ts.isExportDeclaration(statement) ? statement.isTypeOnly : !!statement.importClause?.isTypeOnly;
  const visit = node => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      if (ts.isStringLiteral(node.moduleSpecifier)) add(node.moduleSpecifier, !erased(node));
    } else if (ts.isImportTypeNode(node)) {
      if (ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal))
        add(node.argument.literal, false);
    } else if (ts.isCallExpression(node) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
      const callee = node.expression;
      const loads =
        callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require');
      const mocks =
        ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === 'vi' &&
        MOCK_CALLS.has(callee.name.text);
      if (loads || mocks) add(node.arguments[0], loads);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

/** The file in `sources` that `specifier` names from `file`, the way the build resolves `.js` specifiers. */
function resolveSpecifier(sources, file, specifier) {
  const base = path.normalize(path.join(path.dirname(file), specifier));
  const stem = base.replace(/\.js$/, '');
  return [base, `${stem}.ts`, `${stem}.tsx`, path.join(base, 'index.ts')].find(candidate => sources.has(candidate));
}

/**
 * Boundary violations in `sources`, a map from file path (relative to the package) to its text.
 * A direct one names the offending line. A transitive one names the chain of imports.
 */
export function findViolations(ts, sources) {
  const imports = new Map();
  for (const [file, source] of sources) {
    imports.set(
      file,
      moduleSpecifiers(ts, file, source).map(found =>
        found.specifier.startsWith('.')
          ? { ...found, target: resolveSpecifier(sources, file, found.specifier) }
          : { ...found, package: packageOf(found.specifier) },
      ),
    );
  }

  const violations = [];
  for (const [file, found] of imports) {
    const family = familyOf(file);
    if (!family) continue;

    let direct = false;
    for (const { specifier, line, target } of found) {
      if (!target) continue;
      const other = familyOf(target);
      if (other && other !== family) {
        violations.push(`${file}:${line} chain family "${family}" imports "${other}" through '${specifier}'`);
        direct = true;
      } else if (listsEveryFamily(target)) {
        violations.push(`${file}:${line} chain family "${family}" imports every family through '${specifier}'`);
        direct = true;
      }
    }
    // Tests are not shipped and may use shared code that picks a chain at run time.
    if (direct || TEST.test(file)) continue;

    const cameFrom = new Map([[file, undefined]]);
    const queue = [file];
    for (let current = queue.shift(); current; current = queue.shift()) {
      const other = familyOf(current);
      if (other && other !== family) {
        const chain = [];
        for (let step = current; step; step = cameFrom.get(step)) chain.unshift(step);
        violations.push(`${file} chain family "${family}" loads "${other}": ${chain.join(' -> ')}`);
        break;
      }
      for (const { runtime, target } of imports.get(current) ?? []) {
        if (!runtime || !target || cameFrom.has(target)) continue;
        cameFrom.set(target, current);
        queue.push(target);
      }
    }
  }
  return [...violations, ...findDeliveryViolations(imports)];
}

/** Violations of rules 3 and 4 in `imports`, a map from file path to what the file imports. */
function findDeliveryViolations(imports) {
  const refused = found => found.package !== undefined && !DELIVERY_PACKAGES.includes(found.package);
  const violations = [];
  for (const [file, found] of imports) {
    if (!inDelivery(file)) continue;

    let direct = false;
    for (const each of found) {
      const family = each.target && familyOf(each.target);
      if (family) {
        violations.push(`${file}:${each.line} delivery imports chain family "${family}" through '${each.specifier}'`);
      } else if (each.target && listsEveryFamily(each.target)) {
        violations.push(`${file}:${each.line} delivery imports every family through '${each.specifier}'`);
      } else if (refused(each) && !TEST.test(file)) {
        violations.push(`${file}:${each.line} delivery imports the package "${each.package}"`);
      } else continue;
      direct = true;
    }
    // A delivery test is not shipped: it may use any package, and what shared code loads is not its concern.
    if (direct || TEST.test(file)) continue;

    const cameFrom = new Map([[file, undefined]]);
    const queue = [file];
    for (let current = queue.shift(); current; current = queue.shift()) {
      const runtime = (imports.get(current) ?? []).filter(each => each.runtime);
      const loaded = familyOf(current) ? `chain family "${familyOf(current)}"` : runtime.find(refused)?.package;
      if (loaded) {
        const chain = [];
        for (let step = current; step; step = cameFrom.get(step)) chain.unshift(step);
        const what = familyOf(current) ? loaded : `the package "${loaded}"`;
        violations.push(`${file} delivery loads ${what}: ${chain.join(' -> ')}`);
        break;
      }
      for (const { target } of runtime) {
        if (!target || cameFrom.has(target)) continue;
        cameFrom.set(target, current);
        queue.push(target);
      }
    }
  }
  return violations;
}

/** The chain types and chain keys `@sodax/types` declares, read from the source of its `chain-keys.ts`. */
export function chainVocabulary(ts, source) {
  const tree = ts.createSourceFile('chain-keys.ts', source, ts.ScriptTarget.Latest, true);
  const declared = name => {
    for (const statement of tree.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const { name: declaredName, initializer } of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaredName) || declaredName.text !== name) continue;
        let value = initializer;
        while (value && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))) value = value.expression;
        return value;
      }
    }
    throw new Error(`chain-keys.ts declares no ${name}`);
  };
  return {
    chainTypes: declared('ChainTypeArr').elements.map(element => element.text),
    chainKeys: Object.fromEntries(
      declared('ChainKeys').properties.map(property => [property.name.text, property.initializer.text]),
    ),
  };
}

const pascal = word => `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`;
/** `isXrpChainKeyType` is `Is Xrp Chain Key Type`, and `EVM_CHAIN_KEYS` is `Evm Chain Keys`. */
const wordsOf = name => (name.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z0-9]+/g) ?? []).map(pascal);

/**
 * Where `source` names a chain in code that runs: `{ line, what, within }`, `within` being the declarations around
 * it (`relayTxAndWaitPacket`, `SpokeService`, `SpokeService.constructor`). Types and import lists are not code that runs.
 */
export function chainNamings(ts, file, source, { chainTypes, chainKeys }) {
  const spokeKeys = Object.entries(chainKeys).filter(([name]) => name !== HUB_KEY_NAME);
  const keyNames = new Set(spokeKeys.map(([name]) => name));
  const keyValues = new Set(spokeKeys.map(([, value]) => value));
  const typeLiterals = new Set(chainTypes);
  const chainWords = new Set([...chainTypes, ...spokeKeys.map(([name]) => name.split('_')[0])].map(pascal));

  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found = [];
  const add = (node, what, within) =>
    found.push({ line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1, what, within });

  const nameOfIdentifier = name => {
    const words = wordsOf(name);
    const chains = words.filter(word => chainWords.has(word));
    if (chains.length === 0) return undefined;
    // The hub's wallet is an EVM wallet, so asking for one names no spoke chain.
    const evmWallet = words.includes('Wallet') && chains.every(word => word === 'Evm');
    if (/^is[A-Z]/.test(name)) return evmWallet ? undefined : `the chain guard "${name}"`;
    if (/_CHAIN_KEYS(?:_SET)?$/.test(name)) return `the chain keys "${name}"`;
    if (/SpokeService$/.test(name)) return `the chain service "${name}"`;
    return undefined;
  };
  const lastNameOf = expression =>
    ts.isIdentifier(expression)
      ? expression.text
      : ts.isPropertyAccessExpression(expression)
        ? expression.name.text
        : '';

  const visit = (node, within) => {
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;

    let scope = within;
    const owner = node.parent && ts.isClassLike(node.parent) ? node.parent.name?.text : undefined;
    if (ts.isConstructorDeclaration(node) && owner) scope = [...within, `${owner}.constructor`];
    else if (ts.isClassElement(node) && owner && node.name && ts.isIdentifier(node.name))
      scope = [...within, `${owner}.${node.name.text}`];
    else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name)
      scope = [...within, node.name.text];
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && within.length === 0)
      scope = [node.name.text];

    if (ts.isIdentifier(node)) {
      const what = nameOfIdentifier(node.text);
      if (what) add(node, what, scope);
    } else if (ts.isStringLiteralLike(node)) {
      if (typeLiterals.has(node.text)) add(node, `the chain type '${node.text}'`, scope);
      else if (keyValues.has(node.text)) add(node, `the chain key '${node.text}'`, scope);
    } else if (ts.isPropertyAccessExpression(node)) {
      const { expression, name } = node;
      const onSpoke =
        expression.kind === ts.SyntaxKind.ThisKeyword
          ? scope.some(each => /SpokeService$/.test(each))
          : /spoke/i.test(lastNameOf(expression));
      if (ts.isIdentifier(expression) && expression.text === 'ChainKeys' && keyNames.has(name.text))
        add(name, `the chain key "ChainKeys.${name.text}"`, scope);
      else if (onSpoke && name.text === name.text.toLowerCase() && chainWords.has(pascal(name.text)))
        add(name, `the chain service "${name.text}"`, scope);
    }
    ts.forEachChild(node, child => visit(child, scope));
  };
  visit(tree, []);
  return found;
}

const covers = (entry, file) => (entry.path.endsWith('/') ? file.startsWith(entry.path) : file === entry.path);

/**
 * Violations of rules 5 to 7 in `sources`. `list` holds the places that still name a chain, each
 * `{ path, within?, loads?, why }`: a file or a folder (ending in `/`), the declaration inside it, the chain type whose
 * code and library the place also loads, and the reason no question fits. An entry that matches nothing is a violation.
 */
export function findNamingAndLoadingViolations(ts, sources, vocabulary, list) {
  const posix = file => file.split(path.sep).join('/');
  const violations = [];
  const used = new Set();
  const loaded = new Set();

  for (const [index, entry] of list.entries()) {
    const known = Object.keys(entry).every(key => ['path', 'within', 'loads', 'why'].includes(key));
    if (!known || typeof entry.path !== 'string' || typeof entry.why !== 'string' || entry.why.trim() === '')
      violations.push(`${NAMING_LIST} entry ${index + 1} needs a path and a reason, and may add only within and loads`);
  }
  const entries = list.filter(entry => typeof entry.path === 'string');

  const shipped = [...sources].filter(([file]) => isShipped(file));
  for (const [file, source] of shipped) {
    if (familyOf(file) || inDelivery(file)) continue;
    for (const { line, what, within } of chainNamings(ts, file, source, vocabulary)) {
      const entry = entries.find(each => covers(each, posix(file)) && (!each.within || within.includes(each.within)));
      if (entry) used.add(entry);
      else violations.push(`${file}:${line} names ${what} outside a chain folder`);
    }
  }

  const loaders = new Map();
  for (const [file, source] of shipped) {
    const family = familyOf(file);
    const mayLoad = entries.filter(entry => entry.loads && covers(entry, posix(file)));
    for (const { specifier, line, runtime } of moduleSpecifiers(ts, file, source)) {
      if (!runtime) continue;
      if (!specifier.startsWith('.')) {
        const library = libraryOf(specifier);
        if (SHARED_PACKAGES.includes(packageOf(specifier))) continue;
        if (!loaders.has(library)) loaders.set(library, []);
        loaders.get(library).push({ file, line, family, mayLoad });
        continue;
      }
      // Rules 1 and 2 cover what a chain folder loads, and the files of src/chains are where chain types meet.
      const target = resolveSpecifier(sources, file, specifier);
      if (family || !target || path.dirname(file) === CHAINS_DIR) continue;
      const other = familyOf(target);
      if (other) {
        const entry = mayLoad.find(each => each.loads === other);
        if (entry) loaded.add(entry);
        else violations.push(`${file}:${line} loads chain type "${other}" through '${specifier}'`);
      } else if (listsEveryFamily(target) && !LOADS_EVERY_CHAIN.includes(file)) {
        violations.push(`${file}:${line} loads every chain type through '${specifier}'`);
      }
    }
  }
  for (const [library, found] of loaders) {
    const families = [...new Set(found.map(each => each.family).filter(Boolean))].sort();
    if (families.length === 0) continue;
    if (families.length > 1) {
      const where = found.filter(each => each.family).map(each => `${each.file}:${each.line}`);
      violations.push(
        `"${library}" is loaded by chain types ${families.map(each => `"${each}"`).join(' and ')}: ${where.join(', ')}`,
      );
    }
    for (const { file, line, family, mayLoad } of found) {
      if (family) continue;
      const entry = mayLoad.find(each => families.includes(each.loads));
      if (entry) loaded.add(entry);
      else
        violations.push(
          `${file}:${line} loads "${library}", the library of chain type "${families[0]}", outside its folder`,
        );
    }
  }

  for (const entry of entries) {
    const place = entry.within ? `${entry.path} ${entry.within}` : entry.path;
    if (!used.has(entry) && !(entry.loads && loaded.has(entry)))
      violations.push(`${NAMING_LIST} lists ${place}, which names no chain any more: remove the entry`);
    else if (entry.loads && !loaded.has(entry))
      violations.push(`${NAMING_LIST} says ${place} loads "${entry.loads}", which it no longer does: remove "loads"`);
  }
  return violations;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const ts = createRequire(path.resolve('package.json'))('typescript');
  const sources = new Map(
    readdirSync(SRC, { withFileTypes: true, recursive: true })
      .filter(entry => entry.isFile() && SOURCE.test(entry.name))
      .map(entry => path.join(entry.parentPath, entry.name))
      .map(file => [file, readFileSync(file, 'utf8')]),
  );
  const vocabulary = chainVocabulary(ts, readFileSync(CHAIN_KEYS_SOURCE, 'utf8'));
  const list = JSON.parse(readFileSync(NAMING_LIST, 'utf8'));
  const violations = [...findViolations(ts, sources), ...findNamingAndLoadingViolations(ts, sources, vocabulary, list)];
  for (const violation of violations) console.error(violation);
  if (violations.length > 0) {
    console.error(
      `check-sdk-chain-boundaries: ${violations.length} violation(s). Move what two families need into src/shared, keep shared code a chain file loads free of other chains, and keep src/delivery free of chain folders and of packages outside ${DELIVERY_PACKAGES.join(', ')}. Outside a chain folder, ask the chain contract (SpokeService.ask) or delivery instead of naming a chain, and keep a chain type's library in its folder: a package several may load goes in SHARED_PACKAGES.`,
    );
    process.exit(1);
  }
  const chainFiles = [...sources.keys()].filter(familyOf).length;
  const deliveryFiles = [...sources.keys()].filter(inDelivery).length;
  console.log(
    `check-sdk-chain-boundaries: ${chainFiles} files in src/chains load no other chain family, and ${deliveryFiles} files in src/delivery load no chain`,
  );
  console.log(
    `check-sdk-chain-boundaries: outside them nothing names a chain or loads a chain's code or library, except the ${list.length} places in ${NAMING_LIST}`,
  );
}
