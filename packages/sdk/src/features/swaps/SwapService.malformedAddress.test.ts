import { afterEach, beforeEach, describe, expect, it, type Mock, type MockInstance, vi } from 'vitest';
import { ChainKeys, getChainType, spokeChainConfig, type SpokeChainKey } from '@sodax/types';
import { chains, features } from '../../all.js';
import { Sodax } from '../../Sodax.js';
import { encodeRecipient } from '../../shared/utils/shared-utils.js';
import { stubApproval } from '../../test-utils/approvalAnswers.js';
import { expectErr, expectOk } from '../../test-utils/result.js';
import { SolverApiService } from '../../shared/services/solver/SolverApiService.js';
import type { CreateIntentParams } from './SwapService.js';

const sodax = new Sodax({
  chains,
  features: { ...features, swaps: features.swaps.with({ useBackendSubmitTx: false }) },
  solver: { solverApiEndpoint: 'https://api.example.com/v1/intent' },
});

const EVM_ADDRESS = '0x8888888888888888888888888888888888888888';
const VALID: Record<ReturnType<typeof getChainType>, string> = {
  EVM: EVM_ADDRESS,
  SOLANA: 'GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi',
  SUI: '0x46b053464f50836328b6158e1e33e5cf66c0e3ebe5004d30459b23acae5047a0',
  STELLAR: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  STACKS: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
  INJECTIVE: 'inj1cml96vmptgw99syqrrz8az79xer2pcgp0a885r',
  NEAR: 'alice.near',
  BITCOIN: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
  XRP: 'rBTwLga3i2gz3doX6Gva3MgEV8ZCD8jjah',
  TRON: 'TYQvjFWzc2Cnt91LXnk7UJVii3JVfSm69d',
  ZCASH: 't1TFab5a31gE6bxzatfs1KSqiportHDCE3X',
  TON: 'deadbeef'.repeat(8),
  CARDANO: 'addr1vx9jrppy446d7fwntsh23cy55nzutt4jew6yysvnx9tfxychfqm3y',
};
const validAddress = (chainKey: SpokeChainKey) => VALID[getChainType(chainKey)];
/** Unreadable on every chain, including the loose NEAR account ids. */
const MALFORMED = 'Not An Address!';

const ALL_CHAINS = Object.values(spokeChainConfig).map(config => config.chain.key);

function tokenFor(chainKey: SpokeChainKey): string {
  const token = Object.values(spokeChainConfig[chainKey].supportedTokens).find(
    t => sodax.config.getSpokeTokenFromOriginalAssetAddress(chainKey, t.address) !== undefined,
  );
  if (!token) throw new Error(`no usable token on ${chainKey}`);
  return token.address;
}

function swapParams(
  srcChainKey: SpokeChainKey,
  dstChainKey: SpokeChainKey,
  overrides: Partial<CreateIntentParams> = {},
): CreateIntentParams {
  return {
    inputToken: tokenFor(srcChainKey),
    outputToken: tokenFor(dstChainKey),
    inputAmount: 10n ** 12n,
    minOutputAmount: 10n ** 12n,
    deadline: 1_900_000_000n,
    allowPartialFill: false,
    srcChainKey,
    dstChainKey,
    srcAddress: validAddress(srcChainKey),
    dstAddress: validAddress(dstChainKey),
    solver: '0x0000000000000000000000000000000000000000',
    data: '0x',
    ...overrides,
  };
}

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);
/** Node reports an unobserved rejection once the microtask queue drains, so let a macrotask pass. */
const settleRejections = () => new Promise(resolve => setTimeout(resolve, 0));

let allowance: Mock;
let recipient: MockInstance<typeof sodax.spoke.checkReleaseRecipient>;
let quote: MockInstance<typeof SolverApiService.getQuote>;

beforeEach(() => {
  unhandled.length = 0;
  process.on('unhandledRejection', onUnhandled);
  allowance = stubApproval(sodax.spoke, 'isGranted').mockResolvedValue({ ok: true, value: true });
  recipient = vi.spyOn(sodax.spoke, 'checkReleaseRecipient').mockResolvedValue({ ready: true });
  quote = vi.spyOn(SolverApiService, 'getQuote').mockRejectedValue(new Error('no quote expected'));
});
afterEach(() => {
  process.off('unhandledRejection', onUnhandled);
  vi.restoreAllMocks();
});

describe('a swap with an address its chain cannot read', () => {
  const refusals = ALL_CHAINS.flatMap(chainKey => {
    const other = chainKey === ChainKeys.ARBITRUM_MAINNET ? ChainKeys.BSC_MAINNET : ChainKeys.ARBITRUM_MAINNET;
    return [
      { chainKey, field: 'srcAddress', params: swapParams(chainKey, other, { srcAddress: MALFORMED }) },
      { chainKey, field: 'dstAddress', params: swapParams(other, chainKey, { dstAddress: MALFORMED }) },
    ];
  });

  it.each(refusals)('$chainKey: names $field and starts no read', async ({ field, params }) => {
    allowance.mockResolvedValue({ ok: false, error: new Error('rpc down') });
    recipient.mockRejectedValue(new Error('rpc down'));
    const context = { srcChainKey: params.srcChainKey, dstChainKey: params.dstChainKey, field };

    expectErr(await sodax.swaps.isAllowanceValid({ params, raw: true }), 'VALIDATION_FAILED', context);
    expectErr(await sodax.swaps.createIntent({ params, raw: true }), 'VALIDATION_FAILED', context);
    await settleRejections();

    expect(unhandled).toEqual([]);
    expect(allowance).not.toHaveBeenCalled();
    expect(recipient).not.toHaveBeenCalled();
  });

  it.each([
    {
      field: 'srcAddress',
      params: swapParams(ChainKeys.BSC_MAINNET, ChainKeys.ARBITRUM_MAINNET, { srcAddress: MALFORMED }),
    },
    {
      field: 'dstAddress',
      params: swapParams(ChainKeys.BSC_MAINNET, ChainKeys.STELLAR_MAINNET, { dstAddress: MALFORMED }),
    },
    {
      field: 'dstAddress',
      params: swapParams(ChainKeys.BSC_MAINNET, ChainKeys.XRP_MAINNET, {
        outputToken: Object.values(spokeChainConfig[ChainKeys.XRP_MAINNET].supportedTokens).find(
          t => t.address !== spokeChainConfig[ChainKeys.XRP_MAINNET].nativeToken,
        )?.address,
        dstAddress: MALFORMED,
      }),
    },
  ])('createIntent refuses $field to $params.dstChainKey before any read or quote', async ({ field, params }) => {
    const deposit = vi.spyOn(sodax.spoke, 'deposit');

    expectErr(await sodax.swaps.createIntent({ params, raw: true }), 'VALIDATION_FAILED', { field });

    expect(quote).not.toHaveBeenCalled();
    expect(recipient).not.toHaveBeenCalled();
    expect(deposit).not.toHaveBeenCalled();
  });

  it.each([
    { reason: 'an empty amount', inputAmount: 0n, partnerFee: { address: EVM_ADDRESS, percentage: 100 } },
    { reason: 'a fee above the input', inputAmount: 10n, partnerFee: { address: EVM_ADDRESS, amount: 11n } },
  ] as const)('a refund amount refused for $reason starts no read either', async ({ inputAmount, partnerFee }) => {
    allowance.mockResolvedValue({ ok: false, error: new Error('rpc down') });
    const params = swapParams(ChainKeys.BSC_MAINNET, ChainKeys.ARBITRUM_MAINNET, {
      inputAmount,
      refundAddress: '0x7777777777777777777777777777777777777777',
    });

    const result = await sodax.swaps.isAllowanceValid({ params, raw: true, extras: { partnerFee } });
    await settleRejections();

    expect(result.ok).toBe(false);
    expect(unhandled).toEqual([]);
    expect(allowance).not.toHaveBeenCalled();
  });

  it('names srcAddress even when a readable refundAddress is given', async () => {
    const params = swapParams(ChainKeys.BSC_MAINNET, ChainKeys.ARBITRUM_MAINNET, {
      srcAddress: MALFORMED,
      refundAddress: EVM_ADDRESS,
    });

    expectErr(await sodax.swaps.isAllowanceValid({ params, raw: true }), 'VALIDATION_FAILED', { field: 'srcAddress' });
    expect(allowance).not.toHaveBeenCalled();
  });
});

it.each(ALL_CHAINS)('%s: a readable address is checked as the refund and as the payout recipient', async chainKey => {
  const other = chainKey === ChainKeys.ARBITRUM_MAINNET ? ChainKeys.BSC_MAINNET : ChainKeys.ARBITRUM_MAINNET;
  const encoded = encodeRecipient(chainKey, validAddress(chainKey));

  for (const [params, call] of [
    [swapParams(chainKey, other), 0],
    [swapParams(other, chainKey), 1],
  ] as const) {
    recipient.mockClear();
    expect(expectOk(await sodax.swaps.isAllowanceValid({ params, raw: true }))).toBe(true);
    expect(recipient.mock.calls[call]?.[0]).toMatchObject({ chainKey, recipient: encoded });
  }
});
