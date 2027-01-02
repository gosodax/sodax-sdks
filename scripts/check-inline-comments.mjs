#!/usr/bin/env node
// Ratchet on long inline comments: a run of more than two `//` lines in package or app source. Each workspace's count
// must equal scripts/inline-comment-baseline.json; `--update-baseline` records a lower count and never raises one.
// Doc comments (`/** */`), region markers and lint directives are not counted.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareToBaseline, loweredBaseline } from './check-type-casts.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASELINE_PATH = path.join(ROOT, 'scripts', 'inline-comment-baseline.json');
const MAX_LINES = 2;
const COMMENT_LINE = /^\s*\/\/(?!\s*(#region|#endregion|biome-ignore|@ts-))/;

const isCountedSource = file =>
  /^(packages|apps)\/[^/]+\/src\/.*\.tsx?$/.test(file) && !/\.test\.tsx?$|\/(vendor|test-utils|e2e-tests)\//.test(file);

/** First line (1-based) of every run of `//` lines longer than the limit. */
export const longCommentBlocks = source => {
  const starts = [];
  let run = 0;
  for (const [index, line] of [...source.split('\n'), ''].entries()) {
    if (COMMENT_LINE.test(line)) {
      run += 1;
      continue;
    }
    if (run > MAX_LINES) starts.push(index - run + 1);
    run = 0;
  }
  return starts;
};

const blocksByWorkspace = () => {
  const blocks = {};
  const files = execFileSync('git', ['ls-files', '-z', 'packages', 'apps'], { cwd: ROOT, encoding: 'utf8' }).split(
    '\0',
  );
  for (const file of files.filter(isCountedSource)) {
    if (!existsSync(path.join(ROOT, file))) continue;
    const workspace = file.split('/').slice(0, 2).join('/');
    for (const line of longCommentBlocks(readFileSync(path.join(ROOT, file), 'utf8'))) {
      blocks[workspace] ??= [];
      blocks[workspace].push(`${file}:${line}`);
    }
  }
  return blocks;
};

const main = () => {
  const blocks = blocksByWorkspace();
  let baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
  if (process.argv.includes('--update-baseline')) {
    baseline = loweredBaseline(blocks, baseline);
    writeFileSync(BASELINE_PATH, `${JSON.stringify(baseline, null, 2)}\n`);
  }
  const differences = compareToBaseline(blocks, baseline);
  for (const { pkg, count, allowed } of differences) {
    if (count < allowed) {
      console.error(`check-inline-comments: ${pkg} is down to ${count} from ${allowed}. Record it:`);
      console.error('  node scripts/check-inline-comments.mjs --update-baseline');
    } else {
      console.error(`check-inline-comments: ${pkg} has ${count} comments over ${MAX_LINES} lines, allowed ${allowed}.`);
      console.error('  Shorten the new one, or make the code say it. All in this workspace:');
      for (const location of blocks[pkg]) console.error(`    ${location}`);
    }
  }
  if (differences.length > 0) process.exit(1);
  console.log('check-inline-comments: every workspace matches its baseline');
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
