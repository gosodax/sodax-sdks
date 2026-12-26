import { decodeAbiParameters, decodeFunctionData, parseAbiParameters, type Address, type Hex } from 'viem';
import { ChainKeys, type AnalyticsEvent, tronSupportedTokens } from '@sodax/types';
import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '../../shared/config/ConfigService.js';
import type { HubProvider } from '../../shared/types/types.js';
import type { SpokeService } from '../../shared/services/spoke/SpokeService.js';
import { assetManagerAbi } from '../../shared/abis/index.js';
import { encodeAddress, encodeRecipient } from '../../shared/utils/shared-utils.js';
import { invariant } from '../../shared/utils/tiny-invariant.js';
import { expectErr, expectOk } from '../../test-utils/result.js';
import { noopAnalytics, resolveAnalytics } from '../../shared/analytics.js';
import { RecoveryService } from './RecoveryService.js';
import { SodaxError } from '../../errors/SodaxError.js';
import { TRON_TEST_ADDRESS } from '../../chains/tron/tron-test-fixtures.js';

describe('RecoveryService.withdrawHubAsset', () => {
  it('encodes non-EVM spoke addresses before building the asset manager transfer payload', async () => {
    const originalSpokeToken = '0x0000000000000000000000000000000000001000' as Address;
    const hubAsset = '0x0000000000000000000000000000000000002000' as Address;
    const assetManager = '0x0000000000000000000000000000000000003000' as Address;
    const hubWallet = '0x0000000000000000000000000000000000004000' as Address;
    const srcAddress = 'inj1cml96vmptgw99syqrrz8az79xer2pcgp0a885r';
    const amount = 123n;

    const config = {
      getSpokeTokenFromOriginalAssetAddress: vi.fn(() => ({ hubAsset })),
      analytics: noopAnalytics,
    } as unknown as ConfigService; // only the members withdrawHubAsset reads
    const hubProvider = {
      config,
      chainConfig: {
        chain: { key: ChainKeys.SONIC_MAINNET },
        addresses: { assetManager },
      },
      getUserHubWalletAddress: vi.fn(async () => hubWallet),
    } as unknown as HubProvider; // only the members withdrawHubAsset reads
    const spoke = {
      assertListed: vi.fn(),
      sendMessage: vi.fn(async () => ({ ok: true, value: '0xsent' as Hex })),
      assertReleaseRecipientReady: vi.fn(async () => undefined),
    } as unknown as SpokeService; // stubbed send and recipient check
    const recovery = new RecoveryService({ config, hubProvider, spoke });

    const result = await recovery.withdrawHubAsset({
      raw: true,
      params: {
        srcChainKey: ChainKeys.INJECTIVE_MAINNET,
        srcAddress,
        token: originalSpokeToken,
        amount,
      },
    });

    expectOk(result);
    expect(spoke.sendMessage).toHaveBeenCalledOnce();

    const sendMessageParams = vi.mocked(spoke.sendMessage).mock.calls[0]?.[0] as { payload: Hex };
    const [calls] = decodeAbiParameters(parseAbiParameters('(address,uint256,bytes)[]'), sendMessageParams.payload);
    const transferCall = calls[0];
    invariant(transferCall, 'expected one encoded transfer call');

    const decodedTransfer = decodeFunctionData({
      abi: assetManagerAbi,
      data: transferCall[2],
    });

    expect(decodedTransfer.functionName).toBe('transfer');
    expect(decodedTransfer.args[0]).toBe(hubAsset);
    expect(decodedTransfer.args[1]).toBe(encodeAddress(ChainKeys.INJECTIVE_MAINNET, srcAddress));
    expect(decodedTransfer.args[1]).not.toBe(srcAddress);
    expect(decodedTransfer.args[2]).toBe(amount);
  });
});

describe('RecoveryService.withdrawHubAsset — payout to an MPC-relay chain', () => {
  it('refuses a release at the minimum before building the message', async () => {
    const config = {
      getSpokeTokenFromOriginalAssetAddress: vi.fn(() => ({
        ...tronSupportedTokens.TRX,
        hubAsset: '0x0000000000000000000000000000000000002000',
      })),
      analytics: noopAnalytics,
    } as unknown as ConfigService; // only the two members withdrawHubAsset reads
    const hubProvider = { config, getUserHubWalletAddress: vi.fn() } as unknown as HubProvider; // never reached
    const spoke = { assertListed: vi.fn(), sendMessage: vi.fn() } as unknown as SpokeService; // send is never reached
    const recovery = new RecoveryService({ config, hubProvider, spoke });

    const result = await recovery.withdrawHubAsset({
      raw: true,
      params: {
        srcChainKey: ChainKeys.TRON_MAINNET,
        srcAddress: TRON_TEST_ADDRESS,
        token: '0x0000000000000000000000000000000000000000',
        amount: 10_000_000n,
      },
    });

    expectErr(result, 'VALIDATION_FAILED', { reason: 'mpc-payout-below-minimum' });
    expect(hubProvider.getUserHubWalletAddress).not.toHaveBeenCalled();
    expect(spoke.sendMessage).not.toHaveBeenCalled();
  });

  it('refuses a release its recipient would turn away before building the message', async () => {
    const xrpAddress = 'rBTwLga3i2gz3doX6Gva3MgEV8ZCD8jjah';
    const token = '0x0000000000000000000000000000000000000000';
    const config = {
      getSpokeTokenFromOriginalAssetAddress: vi.fn(() => ({
        chainKey: ChainKeys.XRP_MAINNET,
        symbol: 'XRP',
        decimals: 6,
        address: token,
        hubAsset: '0x0000000000000000000000000000000000002000',
      })),
      analytics: noopAnalytics,
    } as unknown as ConfigService; // only the two members withdrawHubAsset reads
    const hubProvider = { config, getUserHubWalletAddress: vi.fn() } as unknown as HubProvider; // never reached
    const refusal = new SodaxError('VALIDATION_FAILED', 'requires a destination tag', { feature: 'recovery' });
    const spoke = {
      assertListed: vi.fn(),
      sendMessage: vi.fn(),
      assertReleaseRecipientReady: vi.fn(async () => {
        throw refusal;
      }),
    } as unknown as SpokeService; // the recipient check refuses, so send is never reached
    const recovery = new RecoveryService({ config, hubProvider, spoke });

    const result = await recovery.withdrawHubAsset({
      raw: true,
      params: { srcChainKey: ChainKeys.XRP_MAINNET, srcAddress: xrpAddress, token, amount: 10_000_000n },
    });

    expect(expectErr(result)).toBe(refusal);
    expect(spoke.assertReleaseRecipientReady).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: 'recovery',
        chainKey: ChainKeys.XRP_MAINNET,
        recipient: encodeRecipient(ChainKeys.XRP_MAINNET, xrpAddress),
        token,
        amount: 10_000_000n,
      }),
    );
    expect(spoke.sendMessage).not.toHaveBeenCalled();
  });
});

describe('RecoveryService.withdrawHubAsset — analytics', () => {
  const withdraw = async (srcChainKey: typeof ChainKeys.TRON_MAINNET | typeof ChainKeys.INJECTIVE_MAINNET) => {
    const events: AnalyticsEvent[] = [];
    const token =
      srcChainKey === ChainKeys.TRON_MAINNET
        ? tronSupportedTokens.TRX.address
        : '0x0000000000000000000000000000000000001000';
    const config = {
      getSpokeTokenFromOriginalAssetAddress: vi.fn(() => ({
        chainKey: srcChainKey,
        address: token,
        symbol: srcChainKey === ChainKeys.TRON_MAINNET ? 'TRX' : 'USDT',
        decimals: 6,
        hubAsset: '0x0000000000000000000000000000000000002000',
      })),
      analytics: resolveAnalytics({ tracker: event => void events.push(event), level: 'detailed' }),
    } as unknown as ConfigService; // only the members withdrawHubAsset reads
    const hubProvider = {
      config,
      chainConfig: {
        chain: { key: ChainKeys.SONIC_MAINNET },
        addresses: { assetManager: '0x0000000000000000000000000000000000003000' },
      },
      getUserHubWalletAddress: vi.fn(async () => '0x0000000000000000000000000000000000004000'),
    } as unknown as HubProvider; // only the members withdrawHubAsset reads
    const spoke = {
      assertListed: vi.fn(),
      sendMessage: vi.fn(async () => ({ ok: true, value: 'returned-id' })),
      assertReleaseRecipientReady: vi.fn(async () => undefined),
    } as unknown as SpokeService; // stubbed send and recipient check
    const recovery = new RecoveryService({ config, hubProvider, spoke });
    const srcAddress =
      srcChainKey === ChainKeys.TRON_MAINNET ? TRON_TEST_ADDRESS : 'inj1cml96vmptgw99syqrrz8az79xer2pcgp0a885r';

    await recovery.withdrawHubAsset({
      raw: false,
      walletProvider: {} as never,
      params: { srcChainKey, srcAddress, token, amount: 11_000_000n },
    });
    return events.find(event => event.phase === 'success')?.data;
  };

  it('reports a Tron withdraw by its relay trackingId, never as a tx hash, and every other chain by tx hash', async () => {
    expect(await withdraw(ChainKeys.TRON_MAINNET)).toEqual({ trackingId: 'returned-id' });
    expect(await withdraw(ChainKeys.INJECTIVE_MAINNET)).toEqual({ txHash: 'returned-id' });
  });
});
