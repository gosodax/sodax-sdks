/** Separate from PartnerFeeClaimService.test.ts, which stubs `postExecution`, the transport under test here. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChainKeys, type Address, type Hex } from '@sodax/types';
import type { ConfigService } from '../../shared/config/ConfigService.js';
import type { HubProvider } from '../../shared/types/types.js';
import type { SpokeService } from '../../shared/services/spoke/SpokeService.js';
import { noopAnalytics } from '../../shared/index.js';
import { PartnerFeeClaimService } from './PartnerFeeClaimService.js';
import { okResponse, stubFetch } from '../../test-utils/fetch.js';
import { expectOk } from '../../test-utils/result.js';
import { mockEvmWalletProvider } from '../../test-utils/walletProviders.js';

const PROTOCOL_INTENTS = '0xaFf2EDb3057ed6f9C1dA6c930b8ddDf2beE573A5' as Address;
const SRC = '0x6c5f91fd68dd7b3a1aedb0f09946659272f523a4' as Address;
const USDC = '0x29219dd400f2Bf60E5a23d13Be72B486D4038894' as Address;
const INTENT_TX_HASH = '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef' as Hex;

const mockFetch = stubFetch();

function makeService(): PartnerFeeClaimService {
  const config = {
    solver: {
      protocolIntentsContract: PROTOCOL_INTENTS,
      solverApiEndpoint: 'https://api.sodax.com/v1/intent',
    },
    logger: { warn: vi.fn(), error: vi.fn() },
    analytics: noopAnalytics,
    isValidIntentRelayChainId: () => true,
    apiKey: 'instance-key',
  } as unknown as ConfigService; // partial: only what the claim and the real solver transport read
  const hubProvider = {
    publicClient: {
      readContract: vi.fn(),
      waitForTransactionReceipt: vi.fn(async () => ({ transactionHash: INTENT_TX_HASH })),
    },
    chainConfig: { chain: { key: ChainKeys.SONIC_MAINNET } },
  } as unknown as HubProvider; // partial: only what the claim reads
  const spoke = {} as unknown as SpokeService; // unused on this path: createIntentAutoSwap is mocked
  return new PartnerFeeClaimService({ config, hubProvider, spoke });
}

beforeEach(() => {
  mockFetch.mockReset();
});

describe('PartnerFeeClaimService.swap — API key on the solver wire', () => {
  it('sends x-api-key with Content-Type intact on the real POST /execute', async () => {
    mockFetch.mockResolvedValueOnce(okResponse({ answer: 'OK', intent_hash: INTENT_TX_HASH }));
    const service = makeService();
    vi.spyOn(service, 'createIntentAutoSwap').mockResolvedValueOnce({ ok: true, value: INTENT_TX_HASH });

    const result = await service.swap({
      raw: false,
      params: { srcChainKey: ChainKeys.SONIC_MAINNET, srcAddress: SRC, fromToken: USDC, amount: 1_000_000n },
      // Its only consumer here, createIntentAutoSwap, is stubbed above.
      walletProvider: mockEvmWalletProvider(),
    });

    expectOk(result);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname).toBe('/v1/intent/execute');
    expect(init?.method).toBe('POST');
    const headers = new Headers(init?.headers);
    expect(headers.get('x-api-key')).toBe('instance-key');
    expect(headers.get('content-type')).toBe('application/json');
  });
});
