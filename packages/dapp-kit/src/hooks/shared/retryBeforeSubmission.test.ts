import { IndeterminateOutcomeError, SodaxError } from '@sodax/sdk';
import { describe, expect, it } from 'vitest';
import { retryBeforeSubmission } from './retryBeforeSubmission.js';

const unknownOutcome = () => new IndeterminateOutcomeError('Outcome unknown', { cause: new Error('timeout') });

function wrap(cause: unknown, levels: number): unknown {
  let error = cause;
  for (let i = 0; i < levels; i++) {
    error = new SodaxError('INTENT_CREATION_FAILED', 'Send failed', { feature: 'swap', cause: error });
  }
  return error;
}

describe('retryBeforeSubmission', () => {
  const shouldRetry = retryBeforeSubmission<unknown>(3);

  it('refuses a SodaxError whose cause is an unknown outcome without a hash', () => {
    expect(shouldRetry(0, wrap(unknownOutcome(), 1))).toBe(false);
  });

  it('refuses an unknown outcome two levels down', () => {
    expect(shouldRetry(0, wrap(unknownOutcome(), 2))).toBe(false);
  });

  it('refuses an unknown outcome at any depth', () => {
    expect(shouldRetry(0, wrap(unknownOutcome(), 6))).toBe(false);
    expect(shouldRetry(0, wrap(unknownOutcome(), 20))).toBe(false);
  });

  it('lets the retry option decide for a plain error', () => {
    expect(shouldRetry(0, new Error('Before submission'))).toBe(true);
    expect(shouldRetry(3, new Error('Before submission'))).toBe(false);
    expect(retryBeforeSubmission<unknown>(false)(0, new Error('Before submission'))).toBe(false);
  });

  it('terminates on a cause loop', () => {
    const error = new Error('loop', { cause: undefined });
    (error as { cause: unknown }).cause = error;
    expect(shouldRetry(0, error)).toBe(true);
    expect(shouldRetry(3, error)).toBe(false);
  });

  it('terminates on a two-error cause loop', () => {
    const a = new Error('a');
    const b = new Error('b', { cause: a });
    (a as { cause: unknown }).cause = b;
    expect(shouldRetry(0, a)).toBe(true);
    expect(shouldRetry(3, a)).toBe(false);
  });
});
