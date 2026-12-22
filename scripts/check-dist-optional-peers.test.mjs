import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { findPeerImports } from './check-dist-optional-peers.mjs';

// The root has no TypeScript of its own; every package that runs this gate has it.
const ts = createRequire(new URL('../packages/sdk/package.json', import.meta.url))('typescript');

const PEER = '@solana/web3.js';

const importsPeer = (t, content) => {
  const dir = mkdtempSync(join(tmpdir(), 'check-dist-optional-peers-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'index.mjs');
  writeFileSync(file, content);
  return findPeerImports(ts, [file], [PEER]).length > 0;
};

for (const [name, content] of [
  ['a static import', `import { PublicKey } from '${PEER}';`],
  ['a re-export', `export { PublicKey } from "${PEER}";`],
  ['a dynamic import', `const load = () => import('${PEER}');`],
  ['a require', `const web3 = require('${PEER}');`],
  ['a sub-path', `import web3 from '${PEER}/lib/index.js';`],
]) {
  test(`flags ${name}`, t => assert.equal(importsPeer(t, content), true));
}

test('ignores the name in strings and comments, and other packages', t => {
  assert.equal(importsPeer(t, `// import '${PEER}'\nconst hint = 'install ${PEER}';\nimport '@solana/web3.js-extra';`), false);
});
