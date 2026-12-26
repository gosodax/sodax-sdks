import assert from 'node:assert/strict';
import test from 'node:test';
import config from '../commitlint.config.mjs';

const accepts = raw => config.plugins[0].rules['no-ai-attribution']({ raw })[0];

test('rejects AI tool attribution', () => {
  assert.equal(accepts('fix: a\n\nCo-Authored-By: Claude <noreply@anthropic.com>'), false);
  assert.equal(accepts('fix: a\n\n🤖 Generated with [Claude Code](https://claude.com)'), false);
});

test('accepts human co-authors and a subject that names a tool', () => {
  assert.equal(accepts('docs: explain the Claude workflow\n\nCo-authored-by: Dana <dana@example.com>'), true);
});
