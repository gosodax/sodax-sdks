#!/usr/bin/env node
// Compares every workspace manifest with scripts/dependency-boundaries.json: `workspace` lists the @sodax/* packages
// each package and app may use, `runtime` the third-party packages an installed package brings in. knip fails on an
// import the manifest does not declare, so together they also cover imports. A new entry is a design decision: see
// "Dependencies" in the root AGENTS.md.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const RECORD = 'scripts/dependency-boundaries.json';

const namesIn = (...groups) => [...new Set(groups.flatMap(group => Object.keys(group ?? {})))].sort();
const isSodax = name => name.startsWith('@sodax/');

const REDIRECT = /^(npm|workspace|file|link|portal|git|github|https?)\b.*:|^[\w-]+\/[\w.-]+/;
// The compiler versions the published types are tested against, installed side by side.
const TYPESCRIPT_ALIASES = /^(typescript-[\w.]+|typescript|@typescript\/native) npm:(typescript|@typescript\/[\w-]+)@/;

/** Versions that name another package or source, so the recorded name would not be what gets installed. */
const redirectedIn = manifest =>
  [manifest.dependencies, manifest.peerDependencies, manifest.optionalDependencies, manifest.devDependencies]
    .flatMap(group => Object.entries(group ?? {}))
    .filter(([name, version]) => {
      if (isSodax(name)) return !/^workspace:[*^~]$/.test(version);
      if (version.startsWith(`npm:${name}@`)) return false;
      return !TYPESCRIPT_ALIASES.test(`${name} ${version}`) && REDIRECT.test(version);
    })
    .map(([name, version]) => `${name} at ${version}`);

/** What a manifest depends on: `@sodax/*` in any group, third-party only where a consumer installs it. */
export const dependenciesOf = manifest => ({
  workspace: namesIn(
    manifest.dependencies,
    manifest.peerDependencies,
    manifest.optionalDependencies,
    manifest.devDependencies,
  ).filter(isSodax),
  runtime: namesIn(manifest.dependencies, manifest.peerDependencies, manifest.optionalDependencies).filter(
    name => !isSodax(name),
  ),
});

const difference = (left, right) => left.filter(name => !right.includes(name));

/** Messages for each dependency that is not recorded and each record that no manifest needs. */
export const compareWithRecord = (manifests, record) => {
  const messages = [];
  const compare = (dir, kind, actual, recorded) => {
    for (const name of difference(actual, recorded)) messages.push(`${dir} may not depend on ${name} (${kind})`);
    for (const name of difference(recorded, actual))
      messages.push(`${dir} no longer uses ${name}: remove it (${kind})`);
  };
  for (const [dir, manifest] of Object.entries(manifests)) {
    const { workspace, runtime } = dependenciesOf(manifest);
    for (const redirect of redirectedIn(manifest)) messages.push(`${dir} may not redirect ${redirect}`);
    compare(dir, 'workspace', workspace, record.workspace[dir] ?? []);
    if (!manifest.private || record.runtime[dir]) compare(dir, 'runtime', runtime, record.runtime[dir] ?? []);
  }
  for (const dir of namesIn(record.workspace, record.runtime)) {
    if (!manifests[dir]) messages.push(`${dir} is recorded but is not a workspace`);
  }
  return messages;
};

/** Any redirect in pnpm-workspace.yaml fails whatever its key looks like, since catalogs and overrides reach every user. */
export const redirectedInWorkspace = workspaceYaml =>
  Array.from(
    workspaceYaml
      .replace(/(^|\s)#.*$/gm, '')
      .replace(/^ +['"]?([@\w./-]+)['"]?: *['"]?(npm:[^'"\s]+)['"]?$/gm, (line, name, version) =>
        TYPESCRIPT_ALIASES.test(`${name} ${version}`) ? '' : line,
      )
      .matchAll(
        /\b(?:npm|workspace|file|link|portal|git|github|gitlab|bitbucket|https?)\b[+\w]*:[^\s'",}]+|(?<=: *['"]?)[\w-]+\/[\w.-]+/g,
      ),
    ([version]) => `pnpm-workspace.yaml may not redirect a dependency to ${version}`,
  );

const readManifests = () =>
  Object.fromEntries(
    ['packages', 'apps']
      .flatMap(base => readdirSync(path.join(ROOT, base)).map(name => `${base}/${name}`))
      .filter(dir => existsSync(path.join(ROOT, dir, 'package.json')))
      .map(dir => [dir, JSON.parse(readFileSync(path.join(ROOT, dir, 'package.json'), 'utf8'))]),
  );

const main = () => {
  const manifests = readManifests();
  const messages = [
    ...compareWithRecord(manifests, JSON.parse(readFileSync(path.join(ROOT, RECORD), 'utf8'))),
    ...redirectedInWorkspace(readFileSync(path.join(ROOT, 'pnpm-workspace.yaml'), 'utf8')),
  ];
  for (const message of messages) console.error(`check-dependency-boundaries: ${message}`);
  if (messages.length > 0) {
    console.error(`If the change is intended, edit ${RECORD} and give the reason in the pull request.`);
    process.exit(1);
  }
  console.log(`check-dependency-boundaries: ${Object.keys(manifests).length} workspaces match the record`);
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
