import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('declares no runtime or peer dependencies', () => {
  const manifest: unknown = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  expect(manifest).not.toHaveProperty('dependencies');
  expect(manifest).not.toHaveProperty('peerDependencies');
});
