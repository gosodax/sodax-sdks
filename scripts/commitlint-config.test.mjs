import assert from 'node:assert/strict';
import test from 'node:test';
import config from '../commitlint.config.mjs';

const accepts = raw => config.plugins[0].rules['no-ai-attribution']({ raw })[0];

test('rejects AI tool attribution', () => {
  assert.equal(accepts('fix: a\n\nCo-Authored-By: Claude <noreply@anthropic.com>'), false);
  assert.equal(accepts('fix: a\n\n🤖 Generated with [Claude Code](https://claude.com)'), false);
});

test('rejects tool accounts that use a GitHub address', () => {
  for (const name of ['Copilot', 'Codex', 'codex[bot]', 'gemini-code-assist[bot]', 'Claude Opus 5.6']) {
    assert.equal(accepts(`fix: a\n\nCo-authored-by: ${name} <1+bot@users.noreply.github.com>`), false, name);
  }
});

test('accepts human co-authors and a subject that names a tool', () => {
  assert.equal(accepts('fix: a\n\nCo-authored-by: Dana Codex <dana@example.com>'), true);
  assert.equal(accepts('fix: a\n\nCo-authored-by: Claude Dupont <claude.dupont@example.fr>'), true);
  assert.equal(accepts('docs: explain the Claude workflow\n\nCo-authored-by: Dana <dana@example.com>'), true);
});

test('ignores the diff that `git commit -v` appends', () => {
  const diff = '# ------------------------ >8 ------------------------\nCo-Authored-By: Claude <noreply@anthropic.com>';
  assert.equal(accepts(`fix: a\n\n${diff}`), true);
});
