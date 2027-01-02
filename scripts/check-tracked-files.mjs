#!/usr/bin/env node
// Keeps working notes out of git: plans, archives, changelog fragments, per-change summaries and stray screenshots.
// The issue tracker holds the plan, the pull request holds the summary, and git history is the archive.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');

// Skills are instructions whatever they are called, and vendored ones keep their upstream file names.
const SKILL_FOLDER = /^\.claude\/skills\//;
const NOTE_FILE = /\.(md|mdx|mdc|txt)$/i;
const NOTE_FOLDER = /(^|\/)(plans?|archives?|tasks|todos?|scratch|worklogs?|lessons)\//i;
const NOTE_TOOL = /(^|\/)\.(changeset|migration)\//;
const NOTE_NAME = /(^|[/._-])(todo|lessons|worklog|scratchpad|plan|summary|design|retro|postmortem)\.[a-z]+$/i;
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|avif|heic|mp4|mov)$/i;
const IMAGE_HOME = /^(packages\/assets|docs\/images|apps\/[^/]+\/public)\//;
const OTHER_LINTER =
  /(^|\/)(\.eslintrc|\.eslintignore|eslint\.config\.|\.prettierrc|\.prettierignore|prettier\.config\.)/;

/** One message per tracked file that does not belong in git. `publishedSources` are pages the docs map lists. */
export const findStrayFiles = (files, publishedSources) => {
  const published = new Set(publishedSources);
  return files.flatMap(file => {
    if (OTHER_LINTER.test(file)) return [`${file}: Biome is the only linter and formatter`];
    if (NOTE_TOOL.test(file)) return [`${file}: release notes come from pull requests; keep no fragments in git`];
    if (IMAGE_FILE.test(file) && !IMAGE_HOME.test(file)) {
      return [`${file}: attach screenshots to the pull request; app and docs images go in their asset folder`];
    }
    if (!NOTE_FILE.test(file) || SKILL_FOLDER.test(file) || published.has(file)) return [];
    // A docs page may be named after a plan or summary; a folder of them is still working notes.
    if (NOTE_FOLDER.test(file) || (NOTE_NAME.test(file) && !file.startsWith('docs/'))) {
      return [`${file}: put plans in the issue's plan comment and summaries in the pull request`];
    }
    return [];
  });
};

const main = () => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 2 ** 26 })
    .split('\0')
    .filter(file => file && existsSync(path.join(ROOT, file)));
  const map = JSON.parse(readFileSync(path.join(ROOT, 'scripts/docs-pages-map.json'), 'utf8'));
  const stray = findStrayFiles(files, [
    ...map.mirrored.map(({ src }) => src),
    ...map.unpublished.filter(src => !NOTE_FOLDER.test(src)),
  ]);
  for (const message of stray) console.error(`check-tracked-files: ${message}`);
  if (stray.length > 0) process.exit(1);
  console.log(`check-tracked-files: ${files.length} tracked files, no working notes or stray images`);
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
