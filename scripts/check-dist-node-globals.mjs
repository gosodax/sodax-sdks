import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

// Post-build gate: fail when built JavaScript reads a Node-only global, which browser apps may not define yet at import.
// Runs from the package directory after the bundler; covers bundled private and vendored code that lint skips.

export const NODE_GLOBALS = ['Buffer', 'process', 'global', 'setImmediate', '__dirname', '__filename', 'require'];

const UNRESOLVED_NAME_CODES = new Set([2304, 2580, 2591]);
const SCRIPT = /\.(?:js|mjs|cjs)$/;

/** Every built script under `dir`, recursively. */
export function listScripts(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile() && SCRIPT.test(entry.name))
    .map(entry => join(entry.parentPath, entry.name));
}

/**
 * Free references to Node-only globals in `files`, found by typechecking them as browser JavaScript:
 * DOM and ES libs only, no `@types/node`, and imports left unresolved so no dependency can declare them.
 * A read guarded by `typeof <name>` (`typeof process !== 'undefined' && process.env`) is safe and allowed.
 */
export function findNodeGlobalRefs(ts, files) {
  const program = ts.createProgram(files, {
    allowJs: true,
    checkJs: true,
    noEmit: true,
    noResolve: true,
    types: [],
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'],
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.Preserve,
  });
  const names = new Set(NODE_GLOBALS);
  const refs = [];
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (!source) continue;
    const starts = new Set();
    for (const diagnostic of program.getSemanticDiagnostics(source)) {
      if (UNRESOLVED_NAME_CODES.has(diagnostic.code) && diagnostic.start !== undefined) starts.add(diagnostic.start);
    }
    if (starts.size === 0) continue;
    visit(ts, source, [], (node, ancestors) => {
      if (!ts.isIdentifier(node) || !names.has(node.text) || !starts.has(node.getStart(source))) return;
      if (isTypeofGuarded(ts, node, ancestors)) return;
      const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
      refs.push({ file, line: line + 1, column: character + 1, name: node.text });
    });
  }
  return refs;
}

function visit(ts, node, ancestors, onNode) {
  onNode(node, ancestors);
  ancestors.push(node);
  ts.forEachChild(node, child => visit(ts, child, ancestors, onNode));
  ancestors.pop();
}

/** True for `typeof name` itself, and for reads on the guarded side of `typeof name … && …` or `typeof name … ? … :`. */
function isTypeofGuarded(ts, identifier, ancestors) {
  const name = identifier.text;
  const checksTypeof = node =>
    (ts.isTypeOfExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) ||
    ts.forEachChild(node, checksTypeof) === true;
  if (ts.isTypeOfExpression(ancestors.at(-1))) return true;
  let inner = identifier;
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const node = ancestors[i];
    const guardedAnd =
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      node.right === inner &&
      checksTypeof(node.left);
    const guardedTernary = ts.isConditionalExpression(node) && node.whenTrue === inner && checksTypeof(node.condition);
    if (guardedAnd || guardedTernary) return true;
    inner = node;
  }
  return false;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const pkgDir = process.cwd();
  const ts = createRequire(join(pkgDir, 'package.json'))('typescript');
  const refs = findNodeGlobalRefs(ts, listScripts(join(pkgDir, 'dist')));
  if (refs.length > 0) {
    console.error(`check-dist-node-globals: ${refs.length} free reference(s) to Node-only globals in dist/:`);
    for (const ref of refs) console.error(`  ${relative(pkgDir, ref.file)}:${ref.line}:${ref.column} ${ref.name}`);
    console.error(
      "Import what the code needs (for example `import { Buffer } from 'buffer'`) instead of reading the global.",
    );
    process.exit(1);
  }
}
