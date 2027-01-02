import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const SCRIPT = path.join(import.meta.dirname, 'check-ai-dev-files.mjs');
const SKILL = "---\nname: add-token\ndescription: 'Use when adding a token'\n---\n\n# Add a token\n";
const VALID = {
  'AGENTS.md': '# Root\n\n[docs](docs/AGENTS.md) [ci](.github/ci.md) `.claude/skills/add-token/`\n',
  'CLAUDE.md': '@AGENTS.md\n',
  'docs/AGENTS.md': '# Docs\n',
  '.github/ci.md': '# CI\n',
  '.claude/skills/add-token/SKILL.md': SKILL,
};

const run = changes => {
  const root = mkdtempSync(path.join(tmpdir(), 'ai-dev-files-'));
  try {
    for (const [file, content] of Object.entries({ ...VALID, ...changes })) {
      mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
      writeFileSync(path.join(root, file), content);
    }
    const { status, stderr } = spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: 'utf8' });
    return { status, stderr };
  } finally {
    rmSync(root, { recursive: true });
  }
};

test('a linked, short set of guides passes', () => {
  assert.deepEqual(run({}), { status: 0, stderr: '' });
});

test('a skill no guide names is left to its own conventions', () => {
  assert.equal(run({ '.claude/skills/vendored/SKILL.md': '---\nname: vendored\n---\n[a](gone.md)\n' }).status, 0);
});

const rejected = [
  ['a link to a missing file', { 'docs/AGENTS.md': '[a](gone.md)\n' }, /links to missing gone\.md/],
  ['a misspelled skill', { 'docs/AGENTS.md': 'Use `.claude/skills/add-tokne/`.\n' }, /missing skill add-tokne/],
  [
    'a description whose quote ends early',
    { '.claude/skills/add-token/SKILL.md': SKILL.replace('adding a token', "adding a chain's token") },
    /must be one quoted line/,
  ],
  ['an unlinked process doc', { '.github/extra.md': '# Extra\n' }, /extra\.md is not linked/],
  [
    'an unlinked guide',
    { 'apps/a/AGENTS.md': '# A\n', 'apps/a/CLAUDE.md': '@AGENTS.md\n' },
    /apps\/a\/AGENTS\.md is not/,
  ],
  ['a guide over the size cap', { 'docs/AGENTS.md': `# Docs\n${'x'.repeat(6_000)}` }, /keep it under 6000/],
  ['an instruction to keep notes', { 'docs/AGENTS.md': 'Write your plan to tasks/todo.md.\n' }, /keep notes in git/],
];

for (const [name, changes, message] of rejected) {
  test(`rejects ${name}`, () => {
    const { status, stderr } = run(changes);
    assert.equal(status, 1);
    assert.match(stderr, message);
  });
}
