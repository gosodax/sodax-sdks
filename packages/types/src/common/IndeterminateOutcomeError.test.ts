import { describe, expect, it } from 'vitest';
import { findIndeterminateOutcomeError, IndeterminateOutcomeError } from './IndeterminateOutcomeError.js';

const unknownOutcome = () => new IndeterminateOutcomeError('Outcome unknown', { cause: new Error('timeout') });

const wrap = (cause: unknown, levels: number): unknown =>
  levels === 0 ? cause : new Error('wrapped', { cause: wrap(cause, levels - 1) });

describe('findIndeterminateOutcomeError', () => {
  it('returns the error itself, or the one in its cause chain at any depth', () => {
    const unknown = unknownOutcome();
    for (const levels of [0, 1, 3, 50]) {
      expect(findIndeterminateOutcomeError(wrap(unknown, levels))).toBe(unknown);
    }
  });

  it('returns the outermost when several are nested', () => {
    const outer = new IndeterminateOutcomeError('outer', { cause: unknownOutcome() });
    expect(findIndeterminateOutcomeError(wrap(outer, 1))).toBe(outer);
  });

  it('follows the cause of a value that is not an Error', () => {
    const unknown = unknownOutcome();
    expect(findIndeterminateOutcomeError({ cause: unknown })).toBe(unknown);
  });

  it.each([
    undefined,
    null,
    'failed',
    4001,
    {},
    new Error('plain'),
    wrap(new Error('plain'), 3),
  ])('returns undefined for %s', error => {
    expect(findIndeterminateOutcomeError(error)).toBeUndefined();
  });

  it('stops on a cause loop', () => {
    const a = new Error('a', { cause: undefined });
    a.cause = new Error('b', { cause: a });
    expect(findIndeterminateOutcomeError(a)).toBeUndefined();
  });
});
