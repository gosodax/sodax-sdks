#!/usr/bin/env node
// Instance state gate for @sodax/sdk, run from the package dir as part of its `checkTs` script.
// An instance holds no state that outlives a call, so every field a class writes once its constructor has run, and
// every collection it changes after that, needs an entry in scripts/instance-state.json that says `why`, as one of:
//   cache      can be dropped without changing a result. Its `test` file shows that, in a test named after the field;
//   call       bookkeeping of one running call, gone when the call ends;
//   exception  outlives a call today, and cannot follow the rule yet.
// An entry for a field no class writes any more fails too, so the list stays the list of what is written.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SRC_DIR = 'src';
const STATE_FILE = 'scripts/instance-state.json';
const KINDS = ['cache', 'call', 'exception'];
const NOT_SHIPPED = /\.test\.ts$|\/(test-utils|e2e-tests)\//;

/** Methods that change the collection they are called on. */
const CHANGES_ITS_COLLECTION = new Set([
  'set',
  'add',
  'delete',
  'clear',
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
  'sort',
  'reverse',
  'fill',
  'copyWithin',
]);

const isFunctionLike = node =>
  ts.isFunctionExpression(node) ||
  ts.isArrowFunction(node) ||
  ts.isFunctionDeclaration(node) ||
  ts.isMethodDeclaration(node) ||
  ts.isGetAccessorDeclaration(node) ||
  ts.isSetAccessorDeclaration(node);

/** The field of `this` that `node` is or reaches into: `this.a`, `this.a.b` and `this.a[key]` all name `a`. */
function fieldOfThis(node) {
  let reached = node;
  while (
    ts.isPropertyAccessExpression(reached) ||
    ts.isElementAccessExpression(reached) ||
    ts.isNonNullExpression(reached)
  ) {
    const holder = reached.expression;
    if (holder.kind === ts.SyntaxKind.ThisKeyword)
      return ts.isPropertyAccessExpression(reached) ? reached.name.text : undefined;
    reached = holder;
  }
  return undefined;
}

/** The field a statement writes, or whose collection it changes; `undefined` for a node that writes none. */
function fieldWrittenBy(node) {
  const isAssignment =
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    node.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
  if (isAssignment) return fieldOfThis(node.left);
  const isStep =
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken);
  if (isStep) return fieldOfThis(node.operand);
  if (ts.isDeleteExpression(node)) return fieldOfThis(node.expression);
  const changesCollection =
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    CHANGES_ITS_COLLECTION.has(node.expression.name.text);
  return changesCollection ? fieldOfThis(node.expression.expression) : undefined;
}

const isPrivate = member =>
  ts.isPrivateIdentifier(member.name) || (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Private) !== 0;

/** Calls `visit(node, constructing)` for every node of `member`; a function written inside it runs later. */
function walk(member, constructing, visit) {
  const descend = (node, stillConstructing) => {
    visit(node, stillConstructing);
    ts.forEachChild(node, child => descend(child, stillConstructing && !isFunctionLike(child)));
  };
  ts.forEachChild(member, child => descend(child, constructing));
}

/**
 * The private methods of `classNode` that run only while it is constructed: every use of one is a call from the
 * constructor, or from another such method.
 */
function constructionOnlyMethods(classNode) {
  const candidates = new Map(
    classNode.members
      .filter(member => ts.isMethodDeclaration(member) && isPrivate(member) && member.body)
      .map(member => [member.name.text, member]),
  );
  for (let shrank = true; shrank; ) {
    const calledWhileConstructing = new Set();
    const usedLater = new Set();
    for (const member of classNode.members) {
      const constructs = ts.isConstructorDeclaration(member) || [...candidates.values()].includes(member);
      walk(member, constructs, (node, constructing) => {
        if (!ts.isPropertyAccessExpression(node) || node.expression.kind !== ts.SyntaxKind.ThisKeyword) return;
        const isCall = ts.isCallExpression(node.parent) && node.parent.expression === node;
        (constructing && isCall ? calledWhileConstructing : usedLater).add(node.name.text);
      });
    }
    const dropped = [...candidates.keys()].filter(name => usedLater.has(name) || !calledWhileConstructing.has(name));
    for (const name of dropped) candidates.delete(name);
    shrank = dropped.length > 0;
  }
  return new Set(candidates.values());
}

/**
 * `Class.field` for every field a class in `source` writes once its constructor has run. A function written inside
 * the constructor runs later, so its writes count; the constructor's own statements do not.
 */
export function findStateWrites(fileName, source) {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const written = new Set();
  const visitClasses = node => {
    if (ts.isClassLike(node) && node.name) {
      const constructionOnly = constructionOnlyMethods(node);
      for (const member of node.members) {
        walk(member, ts.isConstructorDeclaration(member) || constructionOnly.has(member), (inner, constructing) => {
          const field = constructing ? undefined : fieldWrittenBy(inner);
          if (field) written.add(`${node.name.text}.${field}`);
        });
      }
    }
    ts.forEachChild(node, visitClasses);
  };
  visitClasses(file);
  return [...written].sort();
}

/** The words a test title carries for the cache `name`. */
export const cacheTestTitle = name => `${name} is a cache`;

/**
 * What is wrong with the list `entries`, given the fields `written` in the source. `readTest` returns the text of a
 * test file, or `undefined` when there is no such file.
 */
export function findStateViolations(written, entries, readTest) {
  const violations = [];
  for (const name of written) {
    if (!(name in entries)) violations.push(`${name} is written after construction and has no entry in ${STATE_FILE}`);
  }
  for (const [name, { kind, why, test }] of Object.entries(entries)) {
    if (!written.includes(name)) violations.push(`${name} has an entry in ${STATE_FILE} and is no longer written`);
    if (!KINDS.includes(kind)) violations.push(`${name}: kind must be one of ${KINDS.join(', ')}`);
    if (!why) violations.push(`${name}: the entry does not say why`);
    if (kind !== 'cache') continue;
    const tests = test ? readTest(test) : undefined;
    if (tests === undefined) violations.push(`${name}: a cache names the test file that shows it can be dropped`);
    else if (!tests.includes(cacheTestTitle(name))) {
      violations.push(`${name}: ${test} has no test named "${cacheTestTitle(name)}"`);
    }
  }
  return violations;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const files = readdirSync(SRC_DIR, { recursive: true, encoding: 'utf8' })
    .map(name => path.posix.join(SRC_DIR, name.replaceAll('\\', '/')))
    .filter(name => name.endsWith('.ts') && !NOT_SHIPPED.test(name));
  const written = files.flatMap(name => findStateWrites(name, readFileSync(name, 'utf8'))).sort();
  if (process.argv.includes('--list')) {
    console.log(written.join('\n'));
    process.exit(0);
  }
  const entries = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  const readTest = file => (existsSync(file) ? readFileSync(file, 'utf8') : undefined);
  const violations = findStateViolations(written, entries, readTest);
  if (violations.length > 0) {
    console.error(violations.join('\n'));
    console.error(
      `check-instance-state: ${violations.length} violation(s). An instance holds no state that outlives a call: keep the value in the call, or record why the field is a cache or the bookkeeping of a running call.`,
    );
    process.exit(1);
  }
  const count = kind => Object.values(entries).filter(entry => entry.kind === kind).length;
  console.log(
    `check-instance-state: ${written.length} fields are written after construction: ${count('cache')} caches, ${count('call')} for a running call, ${count('exception')} exceptions`,
  );
}
