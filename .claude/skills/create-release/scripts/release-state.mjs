#!/usr/bin/env node
/**
 * Prints where the `@sdks@` release line stands, as JSON, using the version grammar that
 * `pnpm release` enforces: the manifest version on origin/release, the newest tags, and the next
 * rc / stable candidates. The base is the higher of the manifest and the newest tag, because
 * release is often bumped and pushed before its tag exists. Run `git fetch origin --tags` first.
 */
import { execFileSync } from 'node:child_process';
import { compareVersions, parseVersion } from '../../../../scripts/config-version.mjs';

const git = args => execFileSync('git', args, { encoding: 'utf8' }).trim();

const highest = versions =>
  versions.reduce((best, version) => (best === null || compareVersions(version, best) > 0 ? version : best), null);

const tagVersions = git(['tag', '-l', '@sdks@*'])
  .split('\n')
  .map(tag => tag.replace(/^@sdks@/, ''))
  .filter(version => parseVersion(version));

const manifestVersion = JSON.parse(git(['show', 'origin/release:packages/sdk/package.json'])).version;
const newestTag = highest(tagVersions);
const newestStableTag = highest(tagVersions.filter(version => parseVersion(version).rc === null));
const base = highest([manifestVersion, newestTag].filter(Boolean));
const parsed = parseVersion(base);
const line = `${parsed.major}.${parsed.minor}.${parsed.patch}`;

const releaseCommit = version =>
  git(['log', 'origin/release', '-1', '--format=%h', '--fixed-strings', `--grep=chore: release @sdks@${version}`]) ||
  null;

console.log(
  JSON.stringify(
    {
      manifestVersion,
      manifestTagged: tagVersions.includes(manifestVersion),
      manifestReleaseCommit: releaseCommit(manifestVersion),
      newestTag,
      newestStableTag,
      base,
      nextRc: parsed.rc === null ? null : `${line}-rc.${parsed.rc + 1}`,
      stable: parsed.rc === null ? null : line,
      needsLineChoice: parsed.rc === null,
    },
    null,
    2,
  ),
);
