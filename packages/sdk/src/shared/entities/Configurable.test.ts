import { describe, expect, it } from 'vitest';
import { configurable } from './Configurable.js';

type Parts = { readonly marker: string };
type Settings = {
  readonly a?: { readonly url?: string; readonly retries?: number };
  readonly list?: readonly number[];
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

  it('keeps a setting that a later .with() leaves undefined', () => {
    expect(entry.with({ a: { url: 'one' } }).with({ a: { url: undefined } }).settings).toEqual({ a: { url: 'one' } });
  });
});
