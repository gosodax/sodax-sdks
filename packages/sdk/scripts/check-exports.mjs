// Gate: every import path of the package resolves with its types under each module resolution.
// `attw` skips a wildcard path, so each folder behind `./chains/*` and `./features/*` is named here.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const folderPaths = ['chains', 'features'].flatMap(kind =>
  readdirSync(`src/${kind}`, { withFileTypes: true })
    .filter(folder => folder.isDirectory())
    .map(folder => `${kind}/${folder.name}`),
);

const { status } = spawnSync(
  'attw',
  ['--pack', '--ignore-rules=cjs-resolves-to-esm', '--include-entrypoints', ...folderPaths],
  { stdio: 'inherit' },
);
process.exit(status ?? 1);
