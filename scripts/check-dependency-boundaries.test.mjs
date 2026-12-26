import assert from 'node:assert/strict';
import test from 'node:test';
import { compareWithRecord } from './check-dependency-boundaries.mjs';

const record = {
  workspace: { 'packages/sdk': ['@sodax/types'], 'apps/modal': ['@sodax/types'] },
  runtime: { 'packages/sdk': ['viem'] },
};
const manifests = {
  'packages/sdk': { dependencies: { '@sodax/types': '*', viem: '*' } },
  'apps/modal': { private: true, dependencies: { '@sodax/types': '*', react: '*' } },
};

test('manifests that match the record pass, and a private app may add third-party packages', () => {
  assert.deepEqual(compareWithRecord(manifests, record), []);
});

test('a reverse dependency fails, also as a devDependency', () => {
  const changed = {
    ...manifests,
    'packages/sdk': { ...manifests['packages/sdk'], devDependencies: { '@sodax/dapp-kit': '*' } },
  };
  assert.deepEqual(compareWithRecord(changed, record), ['packages/sdk may not depend on @sodax/dapp-kit (workspace)']);
});

test('a new runtime dependency of a published package fails', () => {
  const changed = { ...manifests, 'packages/sdk': { dependencies: { '@sodax/types': '*', viem: '*', lodash: '*' } } };
  assert.deepEqual(compareWithRecord(changed, record), ['packages/sdk may not depend on lodash (runtime)']);
});

test('a stale record and an unknown workspace fail', () => {
  const messages = compareWithRecord({ 'packages/sdk': { dependencies: { '@sodax/types': '*' } } }, record);
  assert.deepEqual(messages, [
    'packages/sdk no longer uses viem: remove it (runtime)',
    'apps/modal is recorded but is not a workspace',
  ]);
});
