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

test('a redirect in a catalog or an override fails', () => {
  const settings = {
    catalog: { 'react-dom': 'npm:react@19.1.1' },
    catalogs: { next: { viem: 'github:someone/viem' } },
    overrides: { '@coral-xyz/anchor>@solana/web3.js': 'npm:react@19.1.1', 'viem@>=2 <3': 'someone/viem' },
  };
  assert.deepEqual(redirectedInWorkspace(settings), [
    'pnpm-workspace.yaml may not redirect react-dom at npm:react@19.1.1',
    'pnpm-workspace.yaml may not redirect @coral-xyz/anchor>@solana/web3.js at npm:react@19.1.1',
    'pnpm-workspace.yaml may not redirect viem@>=2 <3 at someone/viem',
    'pnpm-workspace.yaml may not redirect viem at github:someone/viem',
  ]);
});

test('versions, same-package aliases and the side-by-side TypeScript pass in the workspace file', () => {
  const catalog = { viem: 'npm:viem@2.1.0', react: '^19.1.1', typescript: 'npm:@typescript/typescript6@6.0.2' };
  assert.deepEqual(redirectedInWorkspace({ catalog, overrides: { 'ws@7': '7.5.13', axios: '>=1 <2' } }), []);
});
