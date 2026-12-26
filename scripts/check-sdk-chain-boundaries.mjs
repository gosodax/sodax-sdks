#!/usr/bin/env node
// Chain-folder gate for @sodax/sdk, run from the package dir as the tail of its `checkTs` script.
// An app that leaves a chain out must be able to drop that chain's folder as a unit, so a file in
// src/chains/<family>/ may load its own family and shared code, and never another family:
//   1. no import of another family's folder or of a file that puts every family together, in any form, except
//      that a test may build the whole instance from the entries of src/all.ts;
//   2. no path of run-time imports from a shipped file to another family through shared code.
// Core delivers to every chain type from src/delivery/, so that folder must hold no chain's code:
//   3. no import of a chain folder or of a package outside DELIVERY_PACKAGES, in any form;
//   4. no path of run-time imports from a shipped delivery file to either.
// Shared and feature code asks a chain through its contract, so outside the chain folders and delivery:
//   5. code that runs names no chain: no guard of a spoke chain type or of a non-EVM wallet, no chain key but
//      the hub's, no chain type literal and no named chain service, except the places NAMING_LIST records;
//   6. no shipped file loads a chain folder or a chain type's library at run time, except the files directly in
//      src and src/chains, which put all chain types together and export them, and a listed place that says
//      which chain type it loads. src/Sodax.ts is not one of them: it creates an instance from the entries it is
//      handed, so it is core and loads none.
// A chain type's library is a package its folder loads and SHARED_PACKAGES does not list, so:
//   7. no second chain folder loads it.
// Core is what every app carries, whichever chain types and features it lists, and a feature is listed alone:
//   8. no shipped file outside src/features loads a feature folder at run time, except the files directly in src
//      that put everything together;
//   9. no shipped file of a feature folder loads another feature folder at run time;
//  10. a core file belongs to core: when the shipped files of one chain or feature folder alone use what it
//      defines at run time, it moves to that folder. A name imported through an index counts for the file that
//      defines it, and the main entry's exports count for no one.
// Rules 6, 8 and 9 look at every shipped file's own imports, which covers a path through other files: the first
// import on such a path that leaves core is the one they flag.
// Rules 5 to 7 read syntax and direct imports: they cannot tell a decision from a table, or see a chain
// reached through a value they do not know.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = 'src';
const CHAINS_DIR = path.join(SRC, 'chains');
const FEATURES_DIR = path.join(SRC, 'features');
const DELIVERY_DIR = path.join(SRC, 'delivery');
/** The only packages delivery may load: every app pays for them, so no chain library and no `buffer`. */
export const DELIVERY_PACKAGES = ['@scure/base', '@sodax/types', 'valibot', 'viem'];
/** The packages a chain folder may share with core or another chain folder. Any other it loads is its own library. */
export const SHARED_PACKAGES = ['@noble/hashes', '@scure/base', '@sodax/types', 'buffer', 'viem'];
/** Every chain type's entry, from which a chain's test may build the whole instance. */
const WHOLE_INSTANCE = path.join(SRC, 'all.ts');
const NAMING_LIST = path.join('scripts', 'chain-naming-exceptions.json');
const CHAIN_KEYS_SOURCE = path.join('..', 'types', 'src', 'chains', 'chain-keys.ts');
/** `HUB_CHAIN_KEY` in @sodax/types. The hub is core, so its key and its guards may be named. */
const HUB_KEY_NAME = 'SONIC_MAINNET';
const SOURCE = /\.(?:ts|tsx|mts|cts)$/;
const NOT_SHIPPED = /^(?:test-utils|e2e-tests)$/;
const TEST = /\.test\.(?:ts|tsx)$/;
const MOCK_CALLS = new Set(['mock', 'doMock', 'unmock', 'doUnmock', 'importActual', 'importMock']);

/** The folder directly in `dir` that `file` is in, or undefined for a file that is in none. */
function folderIn(dir, file) {
  const parts = path.relative(dir, file).split(path.sep);
  return parts.length > 1 && parts[0] !== '..' ? parts[0] : undefined;
}

/** The family folder `file` belongs to, or undefined for a file outside src/chains/<family>/. */
export const familyOf = file => folderIn(CHAINS_DIR, file);

/** The feature folder `file` belongs to, or undefined for a file outside src/features/<feature>/. */
export const featureOf = file => folderIn(FEATURES_DIR, file);

/** The folder an app can leave out that `file` is in, or undefined for a file every app carries. */
function ownFolderOf(file) {
  const [family, feature] = [familyOf(file), featureOf(file)];
  return family ? `chains/${family}` : feature && `features/${feature}`;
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

/** The file that creates an instance from the entries it is handed. It is core, though it sits directly in src. */
const CREATES_AN_INSTANCE = path.join(SRC, 'Sodax.ts');
/** True for the files directly in src that put every chain type and feature together and export them. */
const putsEverythingTogether = file => path.dirname(file) === SRC && file !== CREATES_AN_INSTANCE;
/** True for the files that put every family together: those directly in src/chains, and the ones above. */
const listsEveryFamily = file => path.dirname(file) === CHAINS_DIR || putsEverythingTogether(file);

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
      } else if (listsEveryFamily(target) && !(TEST.test(file) && target === WHOLE_INSTANCE)) {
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
      // Rules 1 and 2 cover what a chain folder loads, and the files that list every family are where they meet.
      const target = resolveSpecifier(sources, file, specifier);
      if (family || !target || listsEveryFamily(file)) continue;
      const other = familyOf(target);
      if (other) {
        const entry = mayLoad.find(each => each.loads === other);
        if (entry) loaded.add(entry);
        else violations.push(`${file}:${line} loads chain type "${other}" through '${specifier}'`);
      } else if (listsEveryFamily(target)) {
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

/** Violations of rules 8 and 9 in `sources`. */
export function findFeatureLoadingViolations(ts, sources) {
  const violations = [];
  for (const [file, source] of sources) {
    if (!isShipped(file) || putsEverythingTogether(file)) continue;
    const feature = featureOf(file);
    for (const { specifier, line, runtime } of moduleSpecifiers(ts, file, source)) {
      const target = runtime && specifier.startsWith('.') ? resolveSpecifier(sources, file, specifier) : undefined;
      const loaded = target && featureOf(target);
      if (!loaded || loaded === feature) continue;
      const loader = feature ? `the feature "${feature}"` : familyOf(file) ? `chain type "${familyOf(file)}"` : 'core';
      violations.push(`${file}:${line} ${loader} loads the feature "${loaded}" through '${specifier}'`);
    }
  }
  return violations;
}

/**
 * What `file` exports and imports by name. `defined` holds the names it declares, `passedOn` the names it re-exports
 * with the file and name they come from, `passedOnWhole` the files it re-exports with `export *`, and `used` the names
 * it imports at run time (`*` for the module as a whole).
 */
function namesOf(ts, sources, file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const names = { defined: new Set(), passedOn: new Map(), passedOnWhole: [], used: [] };
  const targetOf = statement =>
    statement.moduleSpecifier?.text.startsWith('.')
      ? resolveSpecifier(sources, file, statement.moduleSpecifier.text)
      : undefined;
  for (const statement of tree.statements) {
    const target = targetOf(statement);
    if (ts.isExportDeclaration(statement)) {
      if (!statement.moduleSpecifier && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const { name } of statement.exportClause.elements) names.defined.add(name.text);
      } else if (target && !statement.exportClause) names.passedOnWhole.push(target);
      else if (target && ts.isNamedExports(statement.exportClause)) {
        for (const { name, propertyName } of statement.exportClause.elements) {
          names.passedOn.set(name.text, { file: target, name: (propertyName ?? name).text });
        }
      }
    } else if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      if (!target || !clause || clause.isTypeOnly) continue;
      const bindings = clause.namedBindings;
      if (clause.name || (bindings && ts.isNamespaceImport(bindings))) names.used.push({ file: target, name: '*' });
      if (bindings && ts.isNamedImports(bindings)) {
        for (const { name, propertyName, isTypeOnly } of bindings.elements) {
          if (!isTypeOnly) names.used.push({ file: target, name: (propertyName ?? name).text });
        }
      }
    } else if (ts.canHaveModifiers(statement)) {
      if (!ts.getModifiers(statement)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
      const declared = ts.isVariableStatement(statement) ? statement.declarationList.declarations : [statement];
      for (const { name } of declared) if (name && ts.isIdentifier(name)) names.defined.add(name.text);
    }
  }
  return names;
}

/** Violations of rule 10 in `sources`. */
export function findMisplacedCoreFiles(ts, sources) {
  const shipped = new Map([...sources].filter(([file]) => isShipped(file)));
  const names = new Map([...shipped].map(([file, source]) => [file, namesOf(ts, shipped, file, source)]));

  /** The file that defines `name`, as seen from `file`: an index passes a name on to where it is declared. */
  const definer = (file, name, visited = new Set()) => {
    const known = names.get(file);
    if (!known || visited.has(file)) return undefined;
    visited.add(file);
    if (name === '*' || known.defined.has(name)) return file;
    const passed = known.passedOn.get(name);
    if (passed) return definer(passed.file, passed.name, visited);
    for (const whole of known.passedOnWhole) {
      const found = definer(whole, name, visited);
      if (found) return found;
    }
    return undefined;
  };

  const usersOf = new Map();
  for (const [file, { used }] of names) {
    for (const use of used) {
      const defining = definer(use.file, use.name);
      if (!defining || defining === file || ownFolderOf(defining)) continue;
      if (!usersOf.has(defining)) usersOf.set(defining, new Set());
      usersOf.get(defining).add(ownFolderOf(file) ?? 'core');
    }
  }
  return [...usersOf]
    .filter(([, users]) => users.size === 1 && !users.has('core'))
    .map(([file, [only]]) => `${file} is core, and src/${only} alone uses it at run time: move it into that folder`)
    .sort();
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
  const violations = [
    ...findViolations(ts, sources),
    ...findNamingAndLoadingViolations(ts, sources, vocabulary, list),
    ...findFeatureLoadingViolations(ts, sources),
    ...findMisplacedCoreFiles(ts, sources),
  ];
  for (const violation of violations) console.error(violation);
  if (violations.length > 0) {
    console.error(
      `check-sdk-chain-boundaries: ${violations.length} violation(s). Move what two families need into src/shared, keep shared code a chain file loads free of other chains, and keep src/delivery free of chain folders and of packages outside ${DELIVERY_PACKAGES.join(', ')}. Outside a chain folder, ask the chain contract (SpokeService.ask) or delivery instead of naming a chain, and keep a chain type's library in its folder: a package several may load goes in SHARED_PACKAGES. Core loads no feature and a feature loads no other: what two of them need is core, and what one alone uses is its own.`,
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
  const featureFiles = [...sources.keys()].filter(featureOf).length;
  console.log(
    `check-sdk-chain-boundaries: core loads no feature, the ${featureFiles} files in src/features load no other feature, and no core file has one folder as its only user`,
  );
}
