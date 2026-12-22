import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { listScripts } from './check-dist-node-globals.mjs';

// Post-build gate: fail when built JavaScript imports an optional peer dependency, which apps may not have installed.
// The bundler leaves peers external, so such an import builds and passes tests here. Declarations may reference them.
// Pass each dist directory that is allowed to import one: `check-dist-optional-peers.mjs dist/privy`.

const packageOf = specifier =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

/** Every `file: peer` pair where a script in `files` imports or requires one of `peers`. */
export function findPeerImports(ts, files, peers) {
  return files.flatMap(file => {
    const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true);
    const imported = new Set(importedFiles.map(({ fileName }) => packageOf(fileName)));
    return peers.filter(peer => imported.has(peer)).map(peer => ({ file, peer }));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const pkgDir = process.cwd();
  const ts = createRequire(join(pkgDir, 'package.json'))('typescript');
  const { peerDependenciesMeta = {} } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
  const peers = Object.keys(peerDependenciesMeta).filter(name => peerDependenciesMeta[name].optional);
  const allowed = process.argv.slice(2).map(dir => join(pkgDir, dir, '/'));
  const files = listScripts(join(pkgDir, 'dist')).filter(file => !allowed.some(dir => file.startsWith(dir)));
  const leaks = findPeerImports(ts, files, peers);
  for (const { file, peer } of leaks) {
    console.error(`check-dist-optional-peers: ${relative(pkgDir, file)} imports ${peer}, an optional peer dependency`);
  }
  if (leaks.length > 0) process.exit(1);
}
