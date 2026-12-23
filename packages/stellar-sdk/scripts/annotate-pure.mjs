import ts from 'typescript';

const RUNS_CODE = new Set([
  ts.SyntaxKind.CallExpression,
  ts.SyntaxKind.NewExpression,
  ts.SyntaxKind.PropertyAccessExpression,
  ts.SyntaxKind.ElementAccessExpression,
  ts.SyntaxKind.BinaryExpression,
  ts.SyntaxKind.SpreadAssignment,
  ts.SyntaxKind.SpreadElement,
]);

/** Whether evaluating `node` does something a bundler must assume has side effects. */
const runsCode = node =>
  !ts.isFunctionLike(node) && (RUNS_CODE.has(node.kind) || (ts.forEachChild(node, runsCode) ?? false));

function loadTimeInitializers(sourceFile) {
  return sourceFile.statements.flatMap(statement => {
    if (ts.isVariableStatement(statement)) {
      return statement.declarationList.declarations.map(({ initializer }) => initializer);
    }
    if (!ts.isClassDeclaration(statement)) return [];
    return statement.members
      .filter(member => ts.isPropertyDeclaration(member) && ts.getModifiers(member)?.some(isStatic))
      .map(({ initializer }) => initializer);
  });
}

const isStatic = ({ kind }) => kind === ts.SyntaxKind.StaticKeyword;

// The arrow function matters: a bundler still evaluates the arguments of a pure call, but not the body of an uncalled function.
const annotate = expression => `/* @__PURE__ */ (() => (${expression}))()`;

/** Rewrites `var X; (function (X) {…})(X || (X = {}));`, which TypeScript emits for an enum or a namespace, as one pure initializer. */
function mergeEnumBody(sourceFile, statement, index) {
  if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) return [];
  const body = ts.skipParentheses(statement.expression.expression);
  const previous = sourceFile.statements[index - 1];
  if (!ts.isFunctionExpression(body) || !previous || !ts.isVariableStatement(previous)) return [];
  const [{ name, initializer }] = previous.declarationList.declarations;
  if (initializer || name.text !== body.parameters[0]?.name.text) return [];
  const inner = body.body.getText().slice(1, -1);
  return [
    {
      start: name.end,
      end: statement.end,
      text: ` = /* @__PURE__ */ ((${name.text}) => {${inner}return ${name.text};\n})({});`,
    },
  ];
}

/**
 * Marks the load-time initializers in compiled `code` as pure, so a bundler drops the classes and constants an app does
 * not use. Runs on the build output to keep the vendored source close to upstream.
 */
export function annotatePure(code) {
  const sourceFile = ts.createSourceFile('module.js', code, ts.ScriptTarget.ESNext, true);
  const edits = [
    ...loadTimeInitializers(sourceFile)
      .filter(initializer => initializer && runsCode(initializer))
      .map(node => ({ start: node.getStart(), end: node.end, text: annotate(node.getText()) })),
    ...sourceFile.statements.flatMap((statement, index) => mergeEnumBody(sourceFile, statement, index)),
  ];
  return edits
    .sort((a, b) => b.start - a.start)
    .reduce((output, { start, end, text }) => output.slice(0, start) + text + output.slice(end), code);
}
