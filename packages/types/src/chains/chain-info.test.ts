import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const importsOf = (file: URL): URL[] =>
  Array.from(
    readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*['"](\.[^'"]+)\.js['"]/g),
    ([, path]) => new URL(`${path}.ts`, file),
  );

const loadedFrom = (entry: URL): string[] => {
  const seen = new Map<string, URL>([[entry.href, entry]]);
  for (const file of seen.values()) for (const next of importsOf(file)) seen.set(next.href, next);
  return [...seen.keys()].map(href => href.slice(href.lastIndexOf('/src/') + 1));
};

describe('chain-info', () => {
  // Every app that checks a chain key loads this file, so a token table here lands in every bundle.
  it('loads no token tables, at any depth', () => {
    expect(loadedFrom(new URL('./chain-info.ts', import.meta.url)).sort()).toEqual([
      'src/chains/chain-info.ts',
      'src/chains/chain-keys.ts',
    ]);
  });
});
