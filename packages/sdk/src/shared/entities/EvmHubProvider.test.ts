/** The hub is read by two clients, the hub provider's and the Sonic spoke service's. `hub` sets both, so both are asserted. */
import { ChainKeys } from '@sodax/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sodax } from '../../Sodax.js';
import { expectDroppableCache } from '../../test-utils/cache.js';
import { serve } from '../../test-utils/scriptedFetch.js';
import { chains, features } from '../../all.js';

const A = 'https://a.example';
const B = 'https://b.example';

// Each configured endpoint URL is at `transport.transports[i].value.url` on the flattened fallback.
// viem's TransportConfig does not declare `transports`; it exists at runtime on a fallback transport.
function endpointUrls(transport: unknown): string[] {
  return (transport as { transports: { value: { url: string } }[] }).transports.map(t => t.value.url);
}

describe('Sodax hub RPC failover wiring', () => {
  it('threads hub.rpcUrls into the hub client and the Sonic spoke client, which serve one chain', () => {
    const sodax = new Sodax({ chains, features, hub: { rpcUrls: [A, B] } });

    for (const { transport } of [sodax.hubProvider.publicClient, sodax.spoke.sonic.publicClient]) {
      expect(transport.type).toBe('fallback');
      expect(endpointUrls(transport)).toEqual([A, B]);
    }
  });

  it('leaves both clients on one endpoint when hub sets none', () => {
    const sodax = new Sodax({ chains, features });

    expect(sodax.hubProvider.publicClient.transport.transports).toHaveLength(1);
    expect(sodax.spoke.sonic.publicClient.transport.transports).toHaveLength(1);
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
      make: () => new Sodax({ chains, features }).hubProvider,
      ask: hubProvider =>
        hubProvider.getUserHubWalletAddress('0x1111111111111111111111111111111111111111', ChainKeys.BSC_MAINNET),
      cost: () => sent.length,
    });
    expect(
      await new Sodax({ chains, features }).hubProvider.getUserHubWalletAddress(
        '0x1111111111111111111111111111111111111111',
        ChainKeys.BSC_MAINNET,
      ),
    ).toBe(hubWallet);
  });
});
