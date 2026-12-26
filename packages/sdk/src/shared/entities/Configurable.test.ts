import { describe, expect, it } from 'vitest';
import { configurable } from './Configurable.js';

type Parts = { readonly marker: string };
type Fee = { readonly address: string } & ({ readonly percentage: number } | { readonly amount: bigint });
type Settings = {
  readonly a?: { readonly url?: string; readonly retries?: number };
  readonly list?: readonly number[];
  readonly partnerFee?: Fee;
};
const entry = configurable<Parts, Settings>({ marker: 'an entry' });

describe('an entry that takes settings', () => {
  it('has none until .with() gives it some', () => {
    expect(entry.settings).toBeUndefined();
  });

  it('gives a new entry with the settings and leaves the one it was called on as it was', () => {
    const configured = entry.with({ a: { url: 'one' } });

    expect(configured.settings).toEqual({ a: { url: 'one' } });
    expect(configured.marker).toBe(entry.marker);
    expect(entry.settings).toBeUndefined();
  });

  it('merges a second .with() over the first, key by key', () => {
    const first = entry.with({ a: { url: 'one', retries: 1 }, list: [1, 2] });
    const second = first.with({ a: { url: 'two' }, list: [3] });

    expect(second.settings).toEqual({ a: { url: 'two', retries: 1 }, list: [3] });
    expect(first.settings).toEqual({ a: { url: 'one', retries: 1 }, list: [1, 2] });
  });

  it('replaces a partner fee with the later one, whole, when the two are of different kinds', () => {
    const fixed = entry.with({ partnerFee: { address: '0xa', amount: 1000n }, a: { retries: 1 } });

    expect(fixed.with({ partnerFee: { address: '0xb', percentage: 50 } }).settings).toEqual({
      partnerFee: { address: '0xb', percentage: 50 },
      a: { retries: 1 },
    });
    expect(fixed.with({ a: { url: 'one' } }).settings?.partnerFee).toEqual({ address: '0xa', amount: 1000n });
    expect(fixed.with({ partnerFee: undefined }).settings?.partnerFee).toEqual({ address: '0xa', amount: 1000n });
  });

  it('keeps a setting that a later .with() leaves undefined', () => {
    expect(entry.with({ a: { url: 'one' } }).with({ a: { url: undefined } }).settings).toEqual({ a: { url: 'one' } });
  });
});
