import assert from 'node:assert/strict';
import test from 'node:test';
import { compareWithRecord, redirectedInWorkspace } from './check-dependency-boundaries.mjs';

const record = {
  workspace: { 'packages/sdk': ['@sodax/types'], 'apps/modal': ['@sodax/types'] },
  runtime: { 'packages/sdk': ['viem'] },
};
const manifests = {
  'packages/sdk': { dependencies: { '@sodax/types': 'workspace:*', viem: '*' } },
  'apps/modal': { private: true, dependencies: { '@sodax/types': 'workspace:*', react: '*' } },
};

test('manifests that match the record pass, and a private app may add third-party packages', () => {
  assert.deepEqual(compareWithRecord(manifests, record), []);
});

test('a reverse dependency fails in every dependency group', () => {
  for (const group of ['devDependencies', 'peerDependencies', 'optionalDependencies']) {
    const sdk = { ...manifests['packages/sdk'], [group]: { '@sodax/dapp-kit': 'workspace:*' } };
    assert.deepEqual(compareWithRecord({ ...manifests, 'packages/sdk': sdk }, record), [
      'packages/sdk may not depend on @sodax/dapp-kit (workspace)',
    ]);
  }
});

test('a new runtime dependency of a published package fails', () => {
  const changed = {
    ...manifests,
    'packages/sdk': { dependencies: { '@sodax/types': 'workspace:*', viem: '*', lodash: '*' } },
  };
  assert.deepEqual(compareWithRecord(changed, record), ['packages/sdk may not depend on lodash (runtime)']);
});

test('a stale record and an unknown workspace fail', () => {
  const messages = compareWithRecord({ 'packages/sdk': { dependencies: { '@sodax/types': 'workspace:*' } } }, record);
  assert.deepEqual(messages, [
    'packages/sdk no longer uses viem: remove it (runtime)',
    'apps/modal is recorded but is not a workspace',
  ]);
});

test('a recorded name that installs something else fails', () => {
  for (const viem of ['npm:@sodax/dapp-kit@2', 'npm:other@1', 'npm:vie@1', 'github:someone/viem', 'file:../viem']) {
    const changed = { ...manifests, 'packages/sdk': { dependencies: { '@sodax/types': 'workspace:*', viem } } };
    assert.deepEqual(compareWithRecord(changed, record), [`packages/sdk may not redirect viem at ${viem}`]);
  }
});

test('an alias to the same package passes', () => {
  const changed = {
    ...manifests,
    'packages/sdk': { dependencies: { '@sodax/types': 'workspace:*', viem: 'npm:viem@2.1.0' } },
  };
  assert.deepEqual(compareWithRecord(changed, record), []);
});

test('a redirect in pnpm-workspace.yaml fails in every form pnpm reads', () => {
  for (const yaml of [
    'catalog:\n  react-dom: npm:react@19.1.1\n',
    'catalog: { react-dom: "npm:react@19.1.1" }\n',
    'catalog:\n  react-dom: >-\n    npm:react@19.1.1\n',
    'overrides:\n  "@coral-xyz/anchor>react-dom": "npm:react@19.1.1"\n',
    "overrides:\n  'react-dom@>=18 <20': npm:react@19.1.1 # reason\n",
    'overrides:\n  "react-dom": "npm:react@19.1.1"\n',
  ]) {
    const expected = ['pnpm-workspace.yaml may not redirect a dependency to npm:react@19.1.1'];
    assert.deepEqual(redirectedInWorkspace(yaml), expected, yaml);
  }
  assert.equal(redirectedInWorkspace('overrides:\n  a: someone/viem\n  b: github:someone/viem\n').length, 2);
});

test('versions, comments and the side-by-side TypeScript pass in pnpm-workspace.yaml', () => {
  const yaml = `packages:\n  - 'packages/*'\n# see https://pnpm.io\ncatalog:\n  viem: 2.1.0 # npm:viem@2\n  typescript: "npm:@typescript/typescript6@6.0.2"\n`;
  assert.deepEqual(redirectedInWorkspace(yaml), []);
});
