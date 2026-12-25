#!/usr/bin/env node
// Chain-folder gate for @sodax/sdk, run from the package dir as the tail of its `checkTs` script.
// An app that leaves a chain out must be able to drop that chain's folder as a unit, so a file in
// src/chains/<family>/ may load its own family and shared code, and never another family:
//   1. no import of another family's folder or of an index that lists every family, in any form;
//   2. no path of run-time imports from a shipped file to another family through shared code.
// Core delivers to every chain type from src/delivery/, so that folder must hold no chain's code:
//   3. no import of a chain folder or of a package outside DELIVERY_PACKAGES, in any form;
//   4. no path of run-time imports from a shipped delivery file to either.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = 'src';
const CHAINS_DIR = path.join(SRC, 'chains');
const DELIVERY_DIR = path.join(SRC, 'delivery');
/** The only packages delivery may load: every app pays for them, so no chain library and no `buffer`. */
export const DELIVERY_PACKAGES = ['@scure/base', '@sodax/types', 'valibot', 'viem'];
const SOURCE = /\.(?:ts|tsx|mts|cts)$/;
const TEST = /\.test\.(?:ts|tsx)$/;
const MOCK_CALLS = new Set(['mock', 'doMock', 'unmock', 'doUnmock', 'importActual', 'importMock']);

/** The family folder `file` belongs to, or undefined for a file outside src/chains/<family>/. */
export function familyOf(file) {
  const parts = path.relative(CHAINS_DIR, file).split(path.sep);
  return parts.length > 1 && parts[0] !== '..' ? parts[0] : undefined;
}

const inDelivery = file => !path.relative(DELIVERY_DIR, file).startsWith('..');

/** The package a bare specifier names: `viem/chains` is `viem`, `@scure/base/x` is `@scure/base`. */
const packageOf = specifier =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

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

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const ts = createRequire(path.resolve('package.json'))('typescript');
  const sources = new Map(
    readdirSync(SRC, { withFileTypes: true, recursive: true })
      .filter(entry => entry.isFile() && SOURCE.test(entry.name))
      .map(entry => path.join(entry.parentPath, entry.name))
      .map(file => [file, readFileSync(file, 'utf8')]),
  );
  const violations = findViolations(ts, sources);
  for (const violation of violations) console.error(violation);
  if (violations.length > 0) {
    console.error(
      `check-sdk-chain-boundaries: ${violations.length} violation(s). Move what two families need into src/shared, keep shared code a chain file loads free of other chains, and keep src/delivery free of chain folders and of packages outside ${DELIVERY_PACKAGES.join(', ')}.`,
    );
    process.exit(1);
  }
  const chainFiles = [...sources.keys()].filter(familyOf).length;
  const deliveryFiles = [...sources.keys()].filter(inDelivery).length;
  console.log(
    `check-sdk-chain-boundaries: ${chainFiles} files in src/chains load no other chain family, and ${deliveryFiles} files in src/delivery load no chain`,
  );
}
