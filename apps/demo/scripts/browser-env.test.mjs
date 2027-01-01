import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile } from 'vite';
import { BROWSER_ENV_KEYS } from './browser-env.mjs';

const demoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Unprefixed variables that `src/` reads; Vite replaces `NODE_ENV` itself. */
function envNamesReadBySource() {
  const names = fs
    .readdirSync(path.join(demoRoot, 'src'), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && /\.tsx?$/.test(entry.name))
    .flatMap(entry => [
      ...fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8').matchAll(/process\.env\.(\w+)/g),
    ])
    .map(match => match[1]);
  return new Set(names.filter(name => name !== 'NODE_ENV'));
}

it('allows exactly the variables src/ reads', () => {
  assert.deepEqual([...BROWSER_ENV_KEYS].sort(), [...envNamesReadBySource()].sort());
});

it('allows only endpoint URLs, never a key or token', () => {
  assert.deepEqual(
    BROWSER_ENV_KEYS.filter(name => !/_URL$/.test(name)),
    [],
  );
});

for (const command of ['build', 'serve']) {
  it(`gives the browser only allowed variables (vite ${command})`, async t => {
    const allowed = Object.fromEntries(BROWSER_ENV_KEYS.map(name => [name, `https://${name}.test`]));
    const planted = { ...allowed, CANARY_SECRET: 'leaked', SODAX_DEV_WALLET_PRIVATE_KEY: 'leaked' };
    const original = { ...process.env };
    t.after(() => {
      for (const name of Object.keys(planted)) delete process.env[name];
      Object.assign(process.env, original);
    });
    Object.assign(process.env, planted);

    const mode = command === 'build' ? 'production' : 'development';
    const loaded = await loadConfigFromFile({ command, mode }, path.join(demoRoot, 'vite.config.ts'));
    assert.deepEqual(loaded.config.define['process.env'], allowed);
  });
}
