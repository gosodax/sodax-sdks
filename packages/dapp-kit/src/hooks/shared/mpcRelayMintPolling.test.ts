import { SolverIntentStatusCode, spokeChainConfig, type SpokeChainKey } from '@sodax/sdk';
import { describe, expect, it, vi } from 'vitest';
import { MAX_NOT_FOUND_POLLS, STATUS_POLL_MS } from './notFoundStreak.js';

// Drives both solver-backed status hooks through the options they hand React Query.

// The captured options bag is opaque, like the real wrapper's.
let captured: any;

const ref: { current: unknown } = { current: undefined };
vi.mock('react', () => ({
  useRef: (initial: unknown) => {
    ref.current = initial;
    return ref;
  },
}));
vi.mock('./useSodaxContext.js', () => ({
  useSodaxContext: () => ({ sodax: { config: { getChainConfig: (key: SpokeChainKey) => spokeChainConfig[key] } } }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: any) => {
    captured = options;
    return {};
  },
}));

const { useDetailedStatus } = await import('../swap/useDetailedStatus.js');
const { useLeverageYieldDetailedStatus } = await import('../leverageYield/useLeverageYieldDetailedStatus.js');

const notDelivered = { ok: false, error: { code: 'LOOKUP_FAILED', context: { reason: 'relay_not_delivered' } } };
const outage = { ok: false, error: { code: 'LOOKUP_FAILED', context: {} } };
const solverNotFound = {
  ok: true,
  value: { source: 'solver', dstTxHash: '0xhub', data: { status: SolverIntentStatusCode.NOT_FOUND } },
};
const backendPending = { ok: true, value: { source: 'backend', data: { status: 'pending' } } };

const next = (data: unknown, dataUpdateCount: number): number | false =>
  captured.refetchInterval({ state: { data, dataUpdateCount } });

describe.each([
  ['useDetailedStatus', useDetailedStatus],
  ['useLeverageYieldDetailedStatus', useLeverageYieldDetailedStatus],
])('%s while a deposit waits for its mint', (_name, useHook) => {
  const render = (srcChainKey: SpokeChainKey) => useHook({ params: { srcChainKey, srcTxHash: '0xsrc' } });

  it.each<[SpokeChainKey, number, number]>([
    ['bitcoin-mpc', 30, 59.5],
    ['zcash', 15, 29.75],
    ['tron', 3, 5.95],
    ['0xa4b1.arbitrum', 3, 1.95],
  ])('reads a %s deposit every %ds and gives up after %d min', (srcChainKey, everyS, min) => {
    render(srcChainKey);
    let waitedMs = 0;
    for (let update = 1; update <= 1_000; update++) {
      const wait = next(notDelivered, update);
      if (wait === false) break;
      expect(wait).toBe(everyS * 1_000);
      waitedMs += wait;
    }
    expect(waitedMs / 60_000).toBe(min);
  });

  it('gives the solver a full budget at 3s after a long wait for the mint', () => {
    render('bitcoin-mpc');
    for (let update = 1; update <= 100; update++) next(notDelivered, update);
    for (let miss = 1; miss < MAX_NOT_FOUND_POLLS; miss++) {
      expect(next(solverNotFound, 100 + miss)).toBe(STATUS_POLL_MS);
    }
    expect(next(solverNotFound, 100 + MAX_NOT_FOUND_POLLS)).toBe(false);
  });

  it('keeps reading a backend record and an outage every 3s', () => {
    render('bitcoin-mpc');
    expect(next(backendPending, 1)).toBe(STATUS_POLL_MS);
    expect(next(outage, 2)).toBe(STATUS_POLL_MS);
  });
});
