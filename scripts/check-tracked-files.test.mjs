import assert from 'node:assert/strict';
import test from 'node:test';
import { findStrayFiles } from './check-tracked-files.mjs';

const strayPaths = (files, published = []) => findStrayFiles(files, published).map(message => message.split(':')[0]);

test('rejects plans, archives, changelog fragments and per-change summaries', () => {
  const notes = [
    'tasks/todo.md',
    '.cursor/plans/swap.plan.md',
    '.claude/plans/swap.md',
    'packages/sdk/archive/old.md',
    '.changeset/brave-lions.md',
    '.changeset/config.json',
    'implementation.plan.md',
    'packages/SWAP_FEATURE_MIGRATION_SUMMARY.md',
    'config-version-design.md',
    'docs/plans/swap.md',
    'docs/tasks/todo.md',
  ];
  assert.deepEqual(strayPaths(notes), notes);
});

test('accepts guides, templates, published pages and source folders', () => {
  const kept = [
    'AGENTS.md',
    '.github/plan-template.md',
    'docs/resources/plan.mdx',
    'packages/sdk/src/tasks/run.ts',
    '.claude/skills/cloudflare/references/zaraz/IMPLEMENTATION_SUMMARY.md',
  ];
  assert.deepEqual(strayPaths(kept), []);
  assert.deepEqual(strayPaths(['packages/sdk/docs/SUMMARY.md'], ['packages/sdk/docs/SUMMARY.md']), []);
});

test('rejects images outside asset folders', () => {
  assert.deepEqual(strayPaths(['shot.png', 'packages/assets/chain/sonic.png', 'apps/demo/public/a.png']), ['shot.png']);
});

test('rejects ESLint and Prettier config', () => {
  assert.deepEqual(strayPaths(['.prettierrc', 'apps/demo/eslint.config.mjs', 'biome.json']), [
    '.prettierrc',
    'apps/demo/eslint.config.mjs',
  ]);
});
