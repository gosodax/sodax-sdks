import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Gate: an example in documentation or agent guidance follows the one import rule of `@sodax/sdk`.
//   1. a run-time name of a chain type or a feature is imported from its path, never from `@sodax/sdk`;
//   2. `new Sodax(...)` is handed `chains` and `features`;
//   3. `<SodaxProvider>` is handed `config`.
// The names and their paths come from the SDK's recorded public API, so the check needs no build.

const API_RECORD = 'packages/sdk/public-api.txt';
const MAIN = '@sodax/sdk';
// These show v2 code on purpose: the guides that move an app to the next major version, and release history.
const SHOWS_OLDER_CODE = [
  /(^|\/)MIGRATION_V2_TO_V3\.md$/,
  /(^|\/)migration-v2-to-v3\.md$/,
  /\/migration-v1-to-v2\//,
  /(^|\/)CHANGELOG\.md$/,
  /^\.changeset\//,
];
const ANY_FENCE = /^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\2[ \t]*$/gm;
const FENCE = /^([ \t]*)(`{3,}|~{3,})[ \t]*(?:ts|tsx|typescript|js|jsx|javascript)\b[^\n]*\n([\s\S]*?)^\1\2[ \t]*$/gm;

/** The path of every run-time name the main entry exports as a type only, read from the SDK's API record. */
export function pathsOfMovedNames(record) {
  const sections = record.split(/^\/\/ === (.+) ===$/m).slice(1);
  const namesOf = (text, pattern) => [...text.matchAll(pattern)].map(([, name]) => name);
  const paths = new Map();
  let typeOnlyOnMain = [];
  for (let index = 0; index < sections.length; index += 2) {
    const [entry, text] = [sections[index], sections[index + 1]];
    if (entry === MAIN) typeOnlyOnMain = namesOf(text, /^export type \{ (\w+) \};$/gm);
    else
      for (const name of namesOf(text, /^export \{ (\w+) \};$/gm)) paths.set(name, [...(paths.get(name) ?? []), entry]);
  }
  return new Map(typeOnlyOnMain.filter(name => paths.get(name)?.length === 1).map(name => [name, paths.get(name)[0]]));
}

/** The text between the parenthesis or brace at `open` and the one that closes it. */
function enclosed(code, open) {
  const [opening, closing] = code[open] === '(' ? ['(', ')'] : ['{', '}'];
  let depth = 0;
  for (let index = open; index < code.length; index += 1) {
    if (code[index] === opening) depth += 1;
    if (code[index] === closing) depth -= 1;
    if (depth === 0) return code.slice(open + 1, index);
  }
  return code.slice(open + 1);
}

/** An object literal's text without what its values enclose, so only its own keys and spreads are left. */
function ownKeys(literal) {
  let text = literal.slice(1, -1);
  for (let before = ''; before !== text; ) {
    before = text;
    text = text.replace(/\{[^{}]*\}|\([^()]*\)|\[[^[\]]*\]/g, '');
  }
  return text;
}

const withoutComments = code => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

function importViolations(code, movedNames) {
  const violations = [];
  for (const [, typeOnly, names] of code.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s*from\s*['"]@sodax\/sdk['"]/g)) {
    if (typeOnly) continue;
    for (const item of names.split(',').map(name => name.trim())) {
      const name = item.split(/\s+as\s+/)[0];
      const path = movedNames.get(name);
      if (path) violations.push(`imports \`${name}\` from \`${MAIN}\`: import it from \`${path}\``);
    }
  }
  return violations;
}

const MOVED_ONTO_ENTRIES = ['swaps', 'moneyMarket', 'bridge', 'dex', 'leverageYield', 'swapsOptions', 'bridgeOptions'];

/** What is wrong with one options literal of `new Sodax`, as a list of reasons. */
function optionsProblems(options) {
  const keys = ownKeys(options);
  // A spread holds options this check cannot read.
  if (/\.\.\.|…/.test(keys)) return [];
  const has = option => new RegExp(`(^|[\\s,])${option}\\b`).test(keys);
  const missing = ['chains', 'features'].filter(option => !has(option));
  const moved = MOVED_ONTO_ENTRIES.filter(has);
  return [
    ...(missing.length > 0 ? [`is not handed ${missing.map(option => `\`${option}\``).join(' and ')}`] : []),
    ...(moved.length > 0
      ? [
          `sets ${moved.map(option => `\`${option}\``).join(', ')} beside the two options: settings of a feature go on its entry`,
        ]
      : []),
    ...(/\bchains\s*:\s*\{\s*\[/.test(options)
      ? ['sets a chain under `chains` by its key: settings of a chain go on the entry of its type']
      : []),
  ];
}

function constructionViolations(code) {
  const shown = options => {
    const oneLine = options.replace(/\s+/g, ' ');
    return oneLine.length > 40 ? `${oneLine.slice(0, 40).trimEnd()} …` : oneLine;
  };
  const violations = [];
  for (const { index } of code.matchAll(/\bnew Sodax\s*\(/g)) {
    const options = enclosed(code, code.indexOf('(', index)).trim();
    // A variable holds options this check cannot read.
    if (options !== '' && !options.startsWith('{')) continue;
    const problems = options === '' ? ['is not handed `chains` and `features`'] : optionsProblems(options);
    violations.push(...problems.map(problem => `\`new Sodax(${shown(options)})\` ${problem}`));
  }
  for (const { 0: match, index } of code.matchAll(/:\s*SodaxOptions\b[^=;{]*=\s*\{/g)) {
    const options = `{${enclosed(code, index + match.length - 1)}}`;
    violations.push(
      ...optionsProblems(options).map(problem => `the \`SodaxOptions\` object \`${shown(options)}\` ${problem}`),
    );
  }
  // An app may name its own component `SodaxProvider`: only the one of `@sodax/dapp-kit` takes `config`.
  const ownProvider = /import[^;]*\bSodaxProvider\b[^;]*from\s*['"](?!@sodax\/dapp-kit['"])/.test(code);
  for (const { index } of ownProvider ? [] : code.matchAll(/<SodaxProvider\b/g)) {
    const tag = code.slice(index, code.indexOf('>', index) + 1);
    if (!/\bconfig=/.test(tag) && !/\{\s*\.\.\./.test(tag)) violations.push('`<SodaxProvider>` is not handed `config`');
  }
  return violations;
}

/** What breaks the import rule in one markdown file: in its TypeScript and JavaScript code fences, and in a call written in its prose. */
export function findViolations(markdown, movedNames) {
  const inFences = [...markdown.matchAll(FENCE)].flatMap(([, , , body]) => {
    const code = withoutComments(body);
    return [...importViolations(code, movedNames), ...constructionViolations(code)];
  });
  const prose = markdown.replace(ANY_FENCE, '');
  const inProse = [...prose.matchAll(/`([^`\n]*\bnew Sodax\s*\([^`\n]*)`/g)].flatMap(([, span]) =>
    constructionViolations(span),
  );
  return [...inFences, ...inProse];
}

export const showsOlderCode = file => SHOWS_OLDER_CODE.some(pattern => pattern.test(file));

function main() {
  const movedNames = pathsOfMovedNames(readFileSync(API_RECORD, 'utf8'));
  const files = execFileSync('git', ['ls-files', '*.md', '*.mdx'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const violations = files
    .filter(file => !showsOlderCode(file))
    .flatMap(file => findViolations(readFileSync(file, 'utf8'), movedNames).map(violation => `${file}: ${violation}`));
  if (violations.length > 0) {
    console.error(
      `${violations.length} example(s) break the import rule of ${MAIN}:\n${violations.map(line => `  ${line}`).join('\n')}`,
    );
    process.exit(1);
  }
  console.log(
    `check-example-imports: ${files.length} files follow the import rule (${movedNames.size} names have a path).`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
