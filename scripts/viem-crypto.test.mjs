// An app gets one copy of `@noble/*` and `@scure/*` only when our packages declare the versions their viem pins.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const catalog = readFileSync(new URL('../pnpm-workspace.yaml', import.meta.url), 'utf8');
const inCatalog = name => catalog.match(new RegExp(`^  "${name}": "(.+)"$`, 'm'))?.[1];

for (const name of ['sdk', 'wallet-sdk-core', 'wallet-sdk-react']) {
  test(`@sodax/${name} declares the crypto versions its viem pins`, () => {
    const manifest = new URL(`../packages/${name}/package.json`, import.meta.url);
    const viemEntry = createRequire(manifest).resolve('viem/package.json');
    const pinned = Object.entries(read(viemEntry).dependencies).filter(([dep]) => /^@(noble|scure)\//.test(dep));
    assert.ok(pinned.length > 0);

    const { dependencies } = read(manifest);
    for (const [dep, version] of pinned) {
      if (!(dep in dependencies)) continue;
      assert.equal(dependencies[dep], 'catalog:', `${dep} must come from the catalog`);
      assert.equal(inCatalog(dep), version, `${dep} in the catalog`);
    }
  });
}
