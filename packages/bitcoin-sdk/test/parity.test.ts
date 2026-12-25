import { describe, expect, it } from 'vitest';
import upstream from './fixtures/upstream.json' with { type: 'json' };
import { slimLibrary } from './library.js';
import { fixRandomness, runScenarios } from './scenarios.js';

fixRandomness();

describe('keys, payments, signatures, PSBTs and addresses match upstream', async () => {
  const actual: Record<string, unknown> = JSON.parse(JSON.stringify(await runScenarios(slimLibrary)));

  it('runs the captured scenarios', () => {
    expect(Object.keys(actual)).toEqual(Object.keys(upstream.results));
  });

  it.each(Object.entries(upstream.results))('%s', (name, expected) => {
    expect(actual[name]).toEqual(expected);
  });
});
