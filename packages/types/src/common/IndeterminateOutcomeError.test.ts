import { expect, it, vi } from 'vitest';
import * as sodaxTypes from './IndeterminateOutcomeError.js';

it('recognizes an error from another installed copy of the package, and no other error', async () => {
  vi.resetModules();
  const copy = await import('./IndeterminateOutcomeError.js');
  const options = { cause: new Error('lost reply'), trackingId: 'original' };

  expect(copy.IndeterminateOutcomeError).not.toBe(sodaxTypes.IndeterminateOutcomeError);
  const fromCopy = new copy.IndeterminateOutcomeError('Pending', options);
  expect(sodaxTypes.isIndeterminateOutcomeError(fromCopy)).toBe(true);
  expect(sodaxTypes.isIndeterminateOutcomeError(new Error('Unrelated'))).toBe(false);
});
