/**
 * The hub is read by two clients with separate config (`hub.rpcUrls` and `chains.sonic.rpcUrls`), so both are asserted.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChainKeys } from '@sodax/types';
import { Sodax } from '../../Sodax.js';
import { expectDroppableCache } from '../../test-utils/cache.js';
import { serve } from '../../test-utils/scriptedFetch.js';

const A = 'https://a.example';
const B = 'https://b.example';
const C = 'https://c.example';

// Each configured endpoint URL is at `transport.transports[i].value.url` on the flattened fallback.
// viem's TransportConfig does not declare `transports`; it exists at runtime on a fallback transport.
function endpointUrls(transport: unknown): string[] {
  return (transport as { transports: { value: { url: string } }[] }).transports.map(t => t.value.url);
}

describe('Sodax hub RPC failover wiring', () => {
  it('threads hub.rpcUrls into the hub client only, leaving the Sonic spoke client at its default', () => {
    const sodax = new Sodax({ hub: { rpcUrls: [A, B] } });
    const transport = sodax.hubProvider.publicClient.transport;
    expect(transport.type).toBe('fallback');
    expect(endpointUrls(transport)).toEqual([A, B]);
    // Independence: the Sonic spoke knob was untouched, so its client stays single-endpoint.
    expect(sodax.spoke.sonic.publicClient.transport.transports).toHaveLength(1);
  });

  it('threads chains.sonic.rpcUrls into the Sonic spoke client only, leaving the hub client at its default', () => {
    const sodax = new Sodax({ chains: { [ChainKeys.SONIC_MAINNET]: { rpcUrls: [A, B, C] } } });
    const transport = sodax.spoke.sonic.publicClient.transport;
    expect(transport.type).toBe('fallback');
    expect(endpointUrls(transport)).toEqual([A, B, C]);
    // Independence: the hub knob was untouched, so its client stays single-endpoint.
    expect(sodax.hubProvider.publicClient.transport.transports).toHaveLength(1);
  });
});

describe('what EvmHubProvider keeps between calls', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('EvmHubProvider.hubAddressMap is a cache: a new instance reads the same hub wallet address', async () => {
    const hubWallet = `0x${'44'.repeat(20)}`;
    const sent = serve(() => ({
      status: 200,
      json: { jsonrpc: '2.0', id: 1, result: `0x${'00'.repeat(12)}${'44'.repeat(20)}` },
    }));

    await expectDroppableCache({
      make: () => new Sodax().hubProvider,
      ask: hubProvider =>
        hubProvider.getUserHubWalletAddress('0x1111111111111111111111111111111111111111', ChainKeys.BSC_MAINNET),
      cost: () => sent.length,
    });
    expect(
      await new Sodax().hubProvider.getUserHubWalletAddress(
        '0x1111111111111111111111111111111111111111',
        ChainKeys.BSC_MAINNET,
      ),
    ).toBe(hubWallet);
  });
});
