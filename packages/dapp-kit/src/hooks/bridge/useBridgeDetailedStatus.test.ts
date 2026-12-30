import { spokeChainConfig, type SpokeChainKey } from '@sodax/sdk';
import { describe, expect, it, vi } from 'vitest';
import { MAX_MPC_RELAY_NOT_FOUND_POLLS, MAX_NOT_FOUND_POLLS, STATUS_POLL_MS } from '../shared/notFoundStreak.js';

// Pins the hook-to-policy wiring the pure-policy test cannot see: a wrong argument polls forever with those tests green.

// The captured options bag is opaque, like the real wrapper's.
let captured: any;

const refSlots: Array<{ current: unknown }> = [];
let refCursor = 0;

// Only useRef is needed and call order is stable, so this replays React's slot semantics well enough.
vi.mock('react', () => ({
  useRef: (initial: unknown) => {
    const slot = refSlots[refCursor] ?? { current: initial };
    refSlots[refCursor] = slot;
    refCursor += 1;
    return slot;
  },
}));

const getDetailedStatus = vi.fn();
vi.mock('../shared/useSodaxContext.js', () => ({
  useSodaxContext: () => ({
    sodax: {
      bridge: { getDetailedStatus },
      config: { getChainConfig: (key: SpokeChainKey) => spokeChainConfig[key] },
    },
  }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: any) => {
    captured = options;
    return {};
  },
}));

const { useBridgeDetailedStatus } = await import('./useBridgeDetailedStatus.js');

const SRC_CHAIN = '0xa4b1.arbitrum';
const SRC_TX = '0xaaa';
const render = (apiConfig?: { apiKey: string }) => {
  refCursor = 0;
  return useBridgeDetailedStatus({ params: { srcChainKey: SRC_CHAIN, srcTxHash: SRC_TX, apiConfig } });
};

const notDeliveredRead = {
  ok: false,
  error: { code: 'LOOKUP_FAILED', context: { reason: 'relay_not_delivered' } },
};

describe('useBridgeDetailedStatus wiring', () => {
  it('keys the query on the source tx and runs only when both identifiers are present', () => {
    render();
    expect(captured.queryKey).toEqual(['bridge', 'detailedStatus', SRC_CHAIN, SRC_TX]);
    expect(captured.enabled).toBe(true);

    refCursor = 0;
    useBridgeDetailedStatus({ params: { srcChainKey: SRC_CHAIN, srcTxHash: undefined } });
    expect(captured.enabled).toBe(false);
  });

  it('threads a per-request override into the SDK call', async () => {
    render({ apiKey: 'per-action-key' });
    await captured.queryFn();
    expect(getDetailedStatus).toHaveBeenCalledWith(
      { srcChainKey: SRC_CHAIN, srcTxHash: SRC_TX },
      { apiKey: 'per-action-key' },
    );
  });

  it('keys and reads by the destination too, which decides when a Tron-source bridge is delivered', async () => {
    refCursor = 0;
    useBridgeDetailedStatus({ params: { srcChainKey: 'tron', srcTxHash: SRC_TX, dstChainKey: SRC_CHAIN } });
    expect(captured.queryKey).toEqual(['bridge', 'detailedStatus', 'tron', SRC_TX, SRC_CHAIN]);
    await captured.queryFn();
    expect(getDetailedStatus).toHaveBeenLastCalledWith(
      { srcChainKey: 'tron', srcTxHash: SRC_TX, dstChainKey: SRC_CHAIN },
      undefined,
    );
  });

  it('feeds the read into the policy, so a terminal answer stops the poll', () => {
    render();
    const relayed = { ok: true, value: { source: 'relay', data: { dst_tx_hash: '0xdst' } } };
    expect(captured.refetchInterval({ state: { data: relayed, dataUpdateCount: 1 } })).toBe(false);
  });

  it('gives the leg after the hub mint a budget of its own', () => {
    refSlots.length = 0;
    render();
    for (let update = 1; update <= MAX_NOT_FOUND_POLLS - 1; update++) {
      captured.refetchInterval({ state: { data: notDeliveredRead, dataUpdateCount: update } });
    }
    const onwardMiss = {
      ok: false,
      error: { code: 'LOOKUP_FAILED', context: { reason: 'relay_not_delivered', hubTxHash: '0xhub' } },
    };
    expect(captured.refetchInterval({ state: { data: onwardMiss, dataUpdateCount: 40 } })).toBe(STATUS_POLL_MS);
  });

  it('advances the not-delivered budget once per update, and stops when it is spent', () => {
    refSlots.length = 0;
    render();
    // Same dataUpdateCount twice must not double-count, so the cap is reached on update 40, not 20.
    for (let update = 1; update <= MAX_NOT_FOUND_POLLS - 1; update++) {
      captured.refetchInterval({ state: { data: notDeliveredRead, dataUpdateCount: update } });
      captured.refetchInterval({ state: { data: notDeliveredRead, dataUpdateCount: update } });
    }
    expect(captured.refetchInterval({ state: { data: notDeliveredRead, dataUpdateCount: 39 } })).toBe(STATUS_POLL_MS);
    expect(captured.refetchInterval({ state: { data: notDeliveredRead, dataUpdateCount: 40 } })).toBe(false);
  });

  it('gives a miss the SDK tags as an MPC-relay bridge the longer budget', () => {
    refSlots.length = 0;
    render();
    const mpcRelayMiss = {
      ok: false,
      error: { code: 'LOOKUP_FAILED', context: { reason: 'relay_not_delivered', mpcRelay: true } },
    };
    for (let update = 1; update < MAX_MPC_RELAY_NOT_FOUND_POLLS; update++) {
      expect(captured.refetchInterval({ state: { data: mpcRelayMiss, dataUpdateCount: update } })).toBe(STATUS_POLL_MS);
    }
    const last = { state: { data: mpcRelayMiss, dataUpdateCount: MAX_MPC_RELAY_NOT_FOUND_POLLS } };
    expect(captured.refetchInterval(last)).toBe(false);
  });

  it.each<[string, SpokeChainKey, SpokeChainKey, number, number]>([
    ['a Bitcoin deposit', 'bitcoin-mpc', '0xa4b1.arbitrum', 30, 59.5],
    ['a spoke payout to Bitcoin', '0xa4b1.arbitrum', 'bitcoin-mpc', 30, 59.5],
    ['a hub payout to Bitcoin', 'sonic', 'bitcoin-mpc', 30, 59.5],
    ['a Zcash deposit', 'zcash', 'sonic', 15, 29.75],
    ['a Tron deposit', 'tron', 'sonic', 3, 5.95],
    ['a Monad deposit', 'monad', 'sonic', 3, 5.95],
  ])('reads %s (%s to %s) every %is, and gives up on one that never lands after %d min', (_, src, dst, everyS, min) => {
    refSlots.length = 0;
    refCursor = 0;
    useBridgeDetailedStatus({ params: { srcChainKey: src, srcTxHash: SRC_TX, dstChainKey: dst } });
    const mpcRelayMiss = {
      ok: false,
      error: { code: 'LOOKUP_FAILED', context: { reason: 'relay_not_delivered', mpcRelay: true } },
    };
    let waitedMs = 0;
    for (let update = 1; update <= 1_000; update++) {
      const wait = captured.refetchInterval({ state: { data: mpcRelayMiss, dataUpdateCount: update } });
      if (wait === false) break;
      expect(wait).toBe(everyS * 1_000);
      waitedMs += wait;
    }
    expect(waitedMs / 60_000).toBe(min);
  });

  it('does not let one untagged miss cut an MPC-relay streak to the short budget', () => {
    refSlots.length = 0;
    render();
    const mpcRelayMiss = {
      ok: false,
      error: { code: 'LOOKUP_FAILED', context: { reason: 'relay_not_delivered', mpcRelay: true } },
    };
    let update = 0;
    while (update < MAX_NOT_FOUND_POLLS + 5) {
      update += 1;
      captured.refetchInterval({ state: { data: mpcRelayMiss, dataUpdateCount: update } });
    }
    expect(captured.refetchInterval({ state: { data: notDeliveredRead, dataUpdateCount: update + 1 } })).toBe(
      STATUS_POLL_MS,
    );
  });
});
