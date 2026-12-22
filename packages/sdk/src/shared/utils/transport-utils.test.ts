/**
 * viem's `fallback()` makes no network call on its own, but its ranker pings at construction, so those tests stub
 * fetch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPublicClient } from 'viem';
import { buildEvmRpcTransport, type EvmRpcConfig } from './transport-utils.js';
import { stubFetch } from '../../test-utils/fetch.js';

const A = 'https://a.example';
const B = 'https://b.example';
const C = 'https://c.example';

// Read back viem's flattened transport (config + value) the way createPublicClient exposes it.
function inspectTransport(cfg: EvmRpcConfig) {
  return createPublicClient({ transport: buildEvmRpcTransport(cfg) }).transport;
}

// The flattened fallback transport exposes each inner endpoint's URL at `transports[i].value.url`.
// Asserting the URLs (not just the count) proves the right endpoints landed in the right order.
function endpointUrls(cfg: EvmRpcConfig): string[] {
  return inspectTransport(cfg).transports.map((t: { value: { url: string } }) => t.value.url);
}

describe('buildEvmRpcTransport', () => {
  it('builds a fallback transport from the single rpcUrl when rpcUrls is absent, empty or all blank', () => {
    expect(inspectTransport({ rpcUrl: A }).type).toBe('fallback');
    expect(endpointUrls({ rpcUrl: A })).toEqual([A]);
    // Never an empty transport; a malformed all-blank / whitespace-only list (e.g. unset env vars)
    // must not suppress the working rpcUrl.
    expect(endpointUrls({ rpcUrl: A, rpcUrls: [] })).toEqual([A]);
    expect(endpointUrls({ rpcUrl: A, rpcUrls: ['', ''] })).toEqual([A]);
    expect(endpointUrls({ rpcUrl: A, rpcUrls: ['   ', '\t', '\n'] })).toEqual([A]);
  });

  it('drops blank entries and trims usable ones, which then supersede the primary', () => {
    // Proves supersession (not "ignore rpcUrls"): the surviving endpoint is B, and A is gone.
    expect(endpointUrls({ rpcUrl: A, rpcUrls: ['', B] })).toEqual([B]);
    expect(endpointUrls({ rpcUrl: A, rpcUrls: ['  ', B] })).toEqual([B]);
    expect(endpointUrls({ rpcUrl: A, rpcUrls: [`  ${B}  `] })).toEqual([B]);
  });

  it('includes one inner transport per unique endpoint, primary first, in first-seen order', () => {
    expect(inspectTransport({ rpcUrl: A, rpcUrls: [A, B, C] }).type).toBe('fallback');
    expect(endpointUrls({ rpcUrl: A, rpcUrls: [A, B, C] })).toEqual([A, B, C]);
    expect(endpointUrls({ rpcUrl: A, rpcUrls: [A, A, B, B] })).toEqual([A, B]);
  });
});

// `rank` starts a perpetual latency poll, so a single endpoint must not enable it.
describe('buildEvmRpcTransport — rank gating', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('starts latency ranking only when rank is on and multiple endpoints survive, never for a single endpoint', async () => {
    const single = stubFetch().mockRejectedValue(new Error('no network'));
    createPublicClient({ transport: buildEvmRpcTransport({ rpcUrl: A, rpcOptions: { rank: true } }) });
    await vi.advanceTimersByTimeAsync(0);
    expect(single).not.toHaveBeenCalled();

    const multiple = stubFetch().mockRejectedValue(new Error('no network'));
    createPublicClient({ transport: buildEvmRpcTransport({ rpcUrl: A, rpcUrls: [A, B], rpcOptions: { rank: true } }) });
    await vi.advanceTimersByTimeAsync(0);
    expect(multiple).toHaveBeenCalled();
  });
});
