/**
 * Integration tests for the BridgeService `bridge()` orchestrator.
 *
 * Mirrors the fixture pattern established in MoneyMarketService.test.ts:
 *   - The statically imported intent-relay functions are spied on their module namespace and
 *     bound to standalone `vi.fn()`s, so each test can configure relay outcomes.
 *   - One real `Sodax` instance backs every test; instance methods we want to control
 *     (`sodax.bridge.createBridgeIntent`, `sodax.spoke.verifyTxHash`) are stubbed
 *     per-test with `vi.spyOn(...).mockResolvedValueOnce(...)`.
 *
 * Scope: the 4 wrap-paths in `bridge()` that the unit-level error-types and
 * relay-error-mapping tests don't cover end-to-end:
 *
 *   1. createBridgeIntent failure → propagated unchanged (subset narrowing).
 *   2. verifyTxHash failure → wrapped as `BRIDGE_VERIFY_FAILED` with cause + phase + chains.
 *   3. relayTxAndWaitPacket failure → routed through `mapRelayFailureToBridgeError` and
 *      surfaced as `BRIDGE_RELAY_TIMEOUT` (or peer codes) with cause + relayCode + chains.
 *   4. Out-of-union SodaxError thrown from createBridgeIntent → wrapped as `BRIDGE_FAILED`
 *      (the `isBridgeOrchestrationError` guard's else-branch).
 */

import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import {
  AtomicityNotSupportedError,
  decodeAbiParameters,
  decodeFunctionData,
  erc20Abi,
  parseAbiParameters,
} from 'viem';
import type {
  Address,
  EvmAtomicBatchSupport,
  EvmBatchResult,
  EvmRawTransaction,
  IEvmWalletProvider,
  PartnerFee,
  SpokeChainKey,
  BridgeLimit,
  TokenInfo,
} from '@sodax/types';
import {
  ChainKeys,
  DEFAULT_BACKEND_API_TIMEOUT,
  DEFAULT_RELAY_TX_TIMEOUT,
  getIntentRelayChainId,
  tronSupportedTokens,
  monadSupportedTokens,
  xrpSupportedTokens,
  hederaSupportedTokens,
} from '@sodax/types';
import * as IntentRelayApiService from '../shared/services/intentRelay/IntentRelayApiService.js';
import { EvmVaultTokenService } from '../shared/services/hub/EvmVaultTokenService.js';
import { Sodax } from '../shared/entities/Sodax.js';
import type { XrpDestinationReadiness } from '../shared/services/spoke/XrpSpokeService.js';
import { SodaxError } from '../errors/SodaxError.js';
import { isAuthFailure } from '../errors/guards.js';
import { DETAILED_STATUS_NOT_DELIVERED } from '../backendApi/detailedStatusRouting.js';
import type { DepositRecord } from '../shared/services/mpcRelay/MpcRelayApiService.js';
import { invariant } from '../shared/utils/tiny-invariant.js';
import type { BridgeParams, BridgeWithApprovalParams } from './BridgeService.js';
import { ATOMIC_BATCH_UNCONFIRMED } from '../shared/utils/approvalBatch.js';
import { TRON_TEST_ADDRESS } from '../shared/services/spoke/tron-test-fixtures.js';
import { expectErr, expectOk } from '../test-utils/result.js';
import {
  MY_DATA,
  MY_HUB_TX,
  myDataPacketTo,
  myPacket,
  othersPacket,
  RELAYED,
  resumePacketCases,
  SHARED_TX,
  type SharedTxBackend,
  stubSharedTxFetch,
} from '../test-utils/sharedSourceTx.js';
import { mockBitcoinWalletProvider, mockEvmWalletProvider } from '../test-utils/walletProviders.js';

const mocks = {
  relayTxAndWaitPacket: vi.fn(),
  getTransactionPackets: vi.fn(),
  submitTransaction: vi.fn(),
  waitUntilIntentExecuted: vi.fn(),
};
// Captured before it is stubbed, so shared-tx tests can run the real relay wait.
const realRelayTxAndWaitPacket = IntentRelayApiService.relayTxAndWaitPacket;
// Re-bound after every `vi.restoreAllMocks()`, so no test can reach the real intent relay.
const stubIntentRelay = (): void => {
  vi.spyOn(IntentRelayApiService, 'relayTxAndWaitPacket').mockImplementation(mocks.relayTxAndWaitPacket);
  vi.spyOn(IntentRelayApiService, 'getTransactionPackets').mockImplementation(mocks.getTransactionPackets);
  vi.spyOn(IntentRelayApiService, 'submitTransaction').mockImplementation(mocks.submitTransaction);
  vi.spyOn(IntentRelayApiService, 'waitUntilIntentExecuted').mockImplementation(mocks.waitUntilIntentExecuted);
};

const sodax = new Sodax({ bridge: { useBackendSubmitTx: false } });

// Local SpokeChainKey fixtures. Matches the relay-error-mapping.test.ts pattern: avoids
// the `../../../types/src/...` deep import workaround so tests stay decoupled from the
// chain-config layout in @sodax/types.
const BSC = '0x38.bsc' satisfies SpokeChainKey;
const ARBITRUM = '0xa4b1.arbitrum' satisfies SpokeChainKey;
const SOLANA = 'solana' satisfies SpokeChainKey;

const HUB_WALLET = '0x1111111111111111111111111111111111111111' as Address;
const SAMPLE_USER = '0x4444444444444444444444444444444444444444' as Address;
const SAMPLE_DST = '0x5555555555555555555555555555555555555555' as Address;
const SAMPLE_TOKEN = '0x2170Ed0880ac9A755fd29B2688956BD959F933F8' as Address;

const mockEvmProvider = mockEvmWalletProvider();

const bridgeInput = <K extends SpokeChainKey>(
  srcChainKey: K,
  dstChainKey: SpokeChainKey,
  timeout?: number,
): BridgeParams<K, false> =>
  ({
    raw: false,
    walletProvider: mockEvmProvider,
    timeout,
    params: {
      srcAddress: SAMPLE_USER,
      srcChainKey,
      srcToken: SAMPLE_TOKEN,
      amount: 1_000_000n,
      dstChainKey,
      dstToken: SAMPLE_TOKEN,
      recipient: SAMPLE_DST,
    },
  }) as BridgeParams<K, false>;

// Every test stubs the other collaborators it cares about; the Sodax wiring is real and untouched.
beforeEach(stubIntentRelay);

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

// =========================================================================
// Bitcoin USER mode — createBridgeIntent invariants
// =========================================================================

const BTC = ChainKeys.BITCOIN_MAINNET;
// Must be checksum-valid: encodeAddress rejects malformed Bitcoin recipients.
const BTC_USER_ADDR = 'bc1qzy3rx3z4vemc3xgqzy3rx3z4vemc3xgq20evkx';
const BTC_TOKEN = '0:0';
const HUB_BTC_WALLET = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as Address;

const mockBtcProvider = mockBitcoinWalletProvider();

const btcBridgeInput = (): BridgeParams<typeof BTC, false> =>
  ({
    raw: false,
    walletProvider: mockBtcProvider,
    params: {
      srcAddress: BTC_USER_ADDR,
      srcChainKey: BTC,
      srcToken: BTC_TOKEN,
      amount: 100_000n,
      dstChainKey: BSC,
      dstToken: SAMPLE_TOKEN,
      recipient: SAMPLE_DST,
    },
  }) as BridgeParams<typeof BTC, false>;

describe('BridgeService.getFee — global-fee fallback', () => {
  it('falls back to the global fee, charges a per-call partnerFee, and 0n when no fee is configured', () => {
    // Regression: a global `fee` with no `bridge.partnerFee` must still be charged — the effective
    // bridge fee is `bridge.partnerFee ?? fee` (via config.bridgePartnerFee), so a global-only fee
    // is no longer silently dropped. `fee` is a typed SodaxOptions slot — no cast needed.
    const sodaxWithGlobalFee = new Sodax({
      fee: { address: '0x3333333333333333333333333333333333333333', percentage: 100 },
    });

    expect(sodaxWithGlobalFee.bridge.getFee(1_000_000n)).toBeGreaterThan(0n);

    // `sodax` has no configured fee; a per-call partnerFee is charged instead. 100 bps of 1_000_000 = 10_000.
    const perCall = { address: '0x4444444444444444444444444444444444444444', percentage: 100 } as const;
    expect(sodax.bridge.getFee(1_000_000n, perCall)).toBe(10_000n);
    expect(sodax.bridge.getFee(1_000_000n)).toBe(0n);
  });
});

describe('BridgeService.createBridgeIntent — Bitcoin USER mode', () => {
  let ensureRadfiSpy: MockInstance<typeof sodax.spoke.bitcoin.radfi.ensureRadfiAccessToken>;
  let depositSpy: MockInstance<typeof sodax.spoke.deposit>;

  beforeEach(() => {
    Object.defineProperty(sodax.spoke.bitcoin, 'walletMode', { value: 'USER', configurable: true });

    vi.spyOn(sodax.spoke.bitcoin, 'getEffectiveWalletAddress').mockResolvedValue(BTC_USER_ADDR);
    ensureRadfiSpy = vi.spyOn(sodax.spoke.bitcoin.radfi, 'ensureRadfiAccessToken').mockResolvedValue(undefined);
    vi.spyOn(sodax.hubProvider, 'getUserHubWalletAddress').mockResolvedValue(HUB_BTC_WALLET);
    vi.spyOn(sodax.config, 'getSpokeTokenFromOriginalAssetAddress').mockReturnValue({
      address: BTC_TOKEN,
      vault: '0xvault',
      symbol: 'BTC',
      decimals: 8,
      hubAsset: '0x0000000000000000000000000000000000000b7c',
    } as never);
    // Short-circuit data encoding — the test only cares about the Bitcoin wiring before buildBridgeData.
    vi.spyOn(sodax.bridge, 'buildBridgeData').mockReturnValue('0xdata');
    depositSpy = vi.spyOn(sodax.spoke, 'deposit').mockResolvedValue({
      ok: true,
      value: 'btctxhash',
    });
  });

  afterEach(() => {
    Object.defineProperty(sodax.spoke.bitcoin, 'walletMode', { value: 'TRADING', configurable: true });
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('derives the hub wallet from the personal address, skips Radfi auth and EVM simulation', async () => {
    const getEffectiveSpy = vi.spyOn(sodax.spoke.bitcoin, 'getEffectiveWalletAddress');
    const getHubSpy = vi.spyOn(sodax.hubProvider, 'getUserHubWalletAddress');

    const result = await sodax.bridge.createBridgeIntent(btcBridgeInput());

    expectOk(result);
    // Bound Exchange auth is TRADING-only.
    expect(ensureRadfiSpy).not.toHaveBeenCalled();
    // The hub skips EVM simulation for Bitcoin USER deposits.
    expect(depositSpy).toHaveBeenCalledWith(expect.objectContaining({ skipSimulation: true }));
    // The personal address (not a trading address) drives hub wallet derivation and the deposit.
    expect(getEffectiveSpy).toHaveBeenCalledWith(BTC_USER_ADDR);
    expect(getHubSpy).toHaveBeenCalledWith(BTC_USER_ADDR, BTC);
    expect(depositSpy).toHaveBeenCalledWith(expect.objectContaining({ srcAddress: BTC_USER_ADDR }));
  });

  it('rejects a native-BTC deposit below the 546 sat dust limit', async () => {
    const dustInput = btcBridgeInput();
    const result = await sodax.bridge.createBridgeIntent({
      ...dustInput,
      params: { ...dustInput.params, amount: 100n },
    });

    const error = expectErr(result, 'VALIDATION_FAILED');
    expect(error.message).toContain('Invalid amount');
    expect(error.message).toContain('dust limit');
  });
});

// =========================================================================
// BTC destination — post-fee dust check runs its fee math in hub units
// =========================================================================

describe('BridgeService.createBridgeIntent — BTC destination post-fee dust', () => {
  // The partner fee is charged on the hub in 18-dp vault units (buildBridgeData), so the dust
  // estimate must translate sats → hub units, take the fee there, and translate back. A fixed
  // `PartnerFee.amount` is wei-denominated — treating it as sats either trips the
  // fee<=inputAmount invariant (fee wei >> sats) or inflates the fee by 10^10.
  const btcDestInput = (
    amount: bigint,
    partnerFee?: { address: Address; percentage: number } | { address: Address; amount: bigint },
  ): BridgeParams<typeof BSC, false> =>
    ({
      raw: false,
      walletProvider: mockEvmProvider,
      ...(partnerFee ? { extras: { partnerFee } } : {}),
      params: {
        srcAddress: SAMPLE_USER,
        srcChainKey: BSC,
        srcToken: SAMPLE_TOKEN,
        amount,
        dstChainKey: BTC,
        dstToken: BTC_TOKEN,
        recipient: BTC_USER_ADDR,
      },
    }) as BridgeParams<typeof BSC, false>;

  const FEE_ADDR = '0x6666666666666666666666666666666666666666' as Address;

  beforeEach(() => {
    // Full XToken shape: the hub-unit dust math reads `decimals` and `hubAsset` off both endpoints.
    vi.spyOn(sodax.config, 'getSpokeTokenFromOriginalAssetAddress').mockReturnValue({
      address: BTC_TOKEN,
      vault: '0xvault',
      symbol: 'BTC',
      decimals: 8,
      hubAsset: '0xbtchub',
    } as never);
    vi.spyOn(sodax.hubProvider, 'getUserHubWalletAddress').mockResolvedValue(HUB_BTC_WALLET);
    vi.spyOn(sodax.bridge, 'buildBridgeData').mockReturnValue('0xdata');
    vi.spyOn(sodax.spoke, 'deposit').mockResolvedValue({ ok: true, value: '0xtxhash' });
  });

  it('checks post-fee delivery against dust, taking a fixed fee as wei rather than sats', async () => {
    // 100 bps of 600 sats → 6 sats fee → delivered 594 ≥ 546.
    const percentage = await sodax.bridge.createBridgeIntent(
      btcDestInput(600n, { address: FEE_ADDR, percentage: 100 }),
    );
    expectOk(percentage);

    // 10^10 wei = exactly 1 sat worth. 547 sats − 1 sat = 546 ≥ 546 → passes. Before the hub-unit
    // fix this path threw `fee.amount <= inputAmount` (10^10 wei vs 547 "sats").
    const fixed = await sodax.bridge.createBridgeIntent(btcDestInput(547n, { address: FEE_ADDR, amount: 10n ** 10n }));
    expectOk(fixed);

    // 100 bps of 550 sats → delivered 544 < 546; 100 sats worth of fixed fee: 600 − 100 = 500 < 546.
    for (const input of [
      btcDestInput(550n, { address: FEE_ADDR, percentage: 100 }),
      btcDestInput(600n, { address: FEE_ADDR, amount: 100n * 10n ** 10n }),
    ]) {
      const result = await sodax.bridge.createBridgeIntent(input);
      const error = expectErr(result, 'VALIDATION_FAILED');
      expect(error.message).toContain('Post-fee');
    }
  });
});

// =========================================================================
// Stacks raw source — srcPublicKey pre-flight guard (parity with SwapService.createIntent)
// =========================================================================

const STACKS = ChainKeys.STACKS_MAINNET;
const STACKS_SRC_ADDR = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';
const STACKS_TOKEN = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7.token-abtc::abtc';

const stacksRawBridgeInput = (extras?: { srcPublicKey?: string }): BridgeParams<typeof STACKS, true> =>
  ({
    raw: true,
    extras,
    params: {
      srcAddress: STACKS_SRC_ADDR,
      srcChainKey: STACKS,
      srcToken: STACKS_TOKEN,
      amount: 1_000_000n,
      dstChainKey: BSC,
      dstToken: SAMPLE_TOKEN,
      recipient: SAMPLE_DST,
    },
  }) as BridgeParams<typeof STACKS, true>;

// =========================================================================
// buildBridgeData and the BTC-destination dust guard share ONE fee/decimal
// pipeline (`computeBridgeAmounts`). These pin the basis that sharing relies
// on, using REAL config tokens and the real encoder (no buildBridgeData mock),
// so a change to the fee basis or a decimal translation fails here rather than
// silently desynchronizing the guard from what the hub calls withdraw.
// =========================================================================

const realToken = (chainKey: SpokeChainKey, symbol: string) => {
  const token = sodax.config.findSupportedTokenBySymbol(chainKey, symbol);
  if (!token) throw new Error(`fixture missing: ${symbol} on ${chainKey}`);
  return token;
};

describe('BridgeService.buildBridgeData — shared fee/decimal basis', () => {
  const FEE_ADDR = '0x6666666666666666666666666666666666666666' as Address;

  it('discovers the hub asset for native MON and refuses to invent a vault limit', async () => {
    const unexpectedRead = new Error('Unexpected vault read');
    const tokenInfos = vi.spyOn(EvmVaultTokenService, 'getTokenInfos').mockRejectedValue(unexpectedRead);
    const reserves = vi.spyOn(EvmVaultTokenService, 'getVaultReserves').mockRejectedValue(unexpectedRead);

    for (const native of [monadSupportedTokens.MON]) {
      const wrapped = { ...native, chainKey: ChainKeys.SONIC_MAINNET, address: native.hubAsset };
      for (const [from, to] of [
        [native, wrapped],
        [wrapped, native],
      ] as const) {
        expect(sodax.bridge.getBridgeableTokens(from.chainKey, to.chainKey, from.address)).toMatchObject({
          ok: true,
          value: [to],
        });
        expect(sodax.bridge.isBridgeable({ from, to })).toBe(true);
        const error = expectErr(await sodax.bridge.getBridgeableAmount(from, to), 'VALIDATION_FAILED', {
          field: 'route',
          srcChainKey: from.chainKey,
          dstChainKey: to.chainKey,
        });
        expect(error.feature).toBe('bridge');
        expect(error.message).toContain('no vault limit applies');
      }
    }

    expect(tokenInfos).not.toHaveBeenCalled();
    expect(reserves).not.toHaveBeenCalled();
  });

  it('enforces the ZEC, TON and Tron payout floors and the bridge destination chain', () => {
    const token = realToken(ChainKeys.ZCASH_MAINNET, 'ZEC');
    const address = 't1TFab5a31gE6bxzatfs1KSqiportHDCE3X';
    const params = {
      srcChainKey: ChainKeys.ZCASH_MAINNET,
      srcAddress: address,
      srcToken: token.address,
      dstChainKey: ChainKeys.ZCASH_MAINNET,
      dstToken: token.address,
      recipient: address,
      amount: 100_000n,
    };
    expect(() => sodax.bridge.buildBridgeData(params, token, token, undefined)).toThrow(/greater than 0.001 ZEC/);
    expect(sodax.bridge.buildBridgeData({ ...params, amount: 100_001n }, token, token, undefined)).toMatch(
      /^0x[0-9a-f]+$/i,
    );
    expect(() => sodax.bridge.buildBridgeData({ ...params, dstChainKey: ARBITRUM }, token, token, undefined)).toThrow(
      /Payout token chain must match/,
    );

    const tonToken = realToken(ChainKeys.TON_MAINNET, 'USDT');
    const tonParams = {
      srcChainKey: ChainKeys.TON_MAINNET,
      srcAddress: `0x${'12'.repeat(32)}`,
      srcToken: tonToken.address,
      dstChainKey: ChainKeys.TON_MAINNET,
      dstToken: tonToken.address,
      recipient: `0x${'34'.repeat(32)}`,
      amount: 3_000_000n,
    };
    expect(() => sodax.bridge.buildBridgeData(tonParams, tonToken, tonToken, undefined)).toThrow(/greater than 3 USDT/);
    expect(sodax.bridge.buildBridgeData({ ...tonParams, amount: 3_000_001n }, tonToken, tonToken, undefined)).toMatch(
      /^0x[0-9a-f]+$/i,
    );
    expect(() =>
      sodax.bridge.buildBridgeData({ ...tonParams, dstChainKey: ARBITRUM }, tonToken, tonToken, undefined),
    ).toThrow(/Payout token chain must match/);

    // A direct Tron bridge is refused at the delivered floor and encodes one unit above it.
    const tronToken = tronSupportedTokens.USDT;
    const buildTron = (amount: bigint) =>
      sodax.bridge.buildBridgeData(
        {
          srcChainKey: ChainKeys.TRON_MAINNET,
          srcAddress: TRON_TEST_ADDRESS,
          srcToken: tronToken.address,
          dstChainKey: ChainKeys.TRON_MAINNET,
          dstToken: tronToken.address,
          recipient: TRON_TEST_ADDRESS,
          amount,
        },
        tronToken,
        tronToken,
        undefined,
      );
    expect(() => buildTron(3_000_000n)).toThrow(/must be greater than 3 USDT/);
    expect(buildTron(3_000_001n)).toMatch(/^0x[0-9a-f]+$/i);
  });

  it('charges the partner fee in 18-dp hub units on the vault after a deposit, never on the spoke token', () => {
    const src = realToken(ARBITRUM, 'USDC');
    const dst = realToken(ChainKeys.SONIC_MAINNET, 'USDC');
    const amount = 1_000_000n; // 1 USDC at 6 dp
    const params = {
      srcChainKey: src.chainKey,
      srcAddress: SAMPLE_USER,
      srcToken: src.address,
      amount,
      dstChainKey: dst.chainKey,
      dstToken: dst.address,
      recipient: SAMPLE_DST,
    } as never;

    // The fee basis is the amount AFTER the incoming vault translation, so 1% of 1 USDC is
    // 1e16 hub-wei — not 1e4 spoke-base-units. A fixed fee of that exact size must therefore
    // encode identically to the percentage that computes it.
    const hubUnits = EvmVaultTokenService.translateIncomingDecimals(src.decimals, amount);
    const percentageFee = { address: FEE_ADDR, percentage: 100 } as const;
    const expectedFee = sodax.bridge.getFee(hubUnits, percentageFee);
    expect(expectedFee).toBe(hubUnits / 100n);

    const data = sodax.bridge.buildBridgeData(params, src, dst, percentageFee);
    expect(data).toBe(sodax.bridge.buildBridgeData(params, src, dst, { address: FEE_ADDR, amount: expectedFee }));

    // USDC on Arbitrum takes the deposit branch (hubAsset !== vault): the fee targets the vault.
    expect(src.hubAsset.toLowerCase()).not.toBe(src.vault.toLowerCase());
    const { feeTarget, targets } = decodeFeeCall(data, hubUnits / 100n);
    expect(feeTarget.toLowerCase()).toBe(src.vault.toLowerCase());
    expect(targets.map(t => t.toLowerCase())).not.toContain(src.address.toLowerCase());
  });

  it('encodes the delivered amount in the destination token’s units, not hub units', () => {
    const src = realToken(ARBITRUM, 'USDC');
    const dst = realToken(BTC, 'BTC');
    const amount = 1_000_000n; // 1 USDC at 6 dp
    const data = sodax.bridge.buildBridgeData(
      {
        srcChainKey: src.chainKey,
        srcAddress: SAMPLE_USER,
        srcToken: src.address,
        amount,
        dstChainKey: dst.chainKey,
        dstToken: dst.address,
        recipient: BTC_USER_ADDR,
      },
      src,
      dst,
      undefined,
    );

    // 6 dp → 18 dp hub → 8 dp destination: 1e6 → 1e18 → 1e8. The destination transfer must carry the
    // OUTGOING-translated value, which is exactly the `delivered` amount the BTC dust guard checks;
    // encoding the untranslated hub amount would overpay by 10^10.
    // (Hub units legitimately appear too — that is what the vault withdrawal is denominated in — so
    // this asserts the translated value is present, which it never would be without the translation.)
    const hubUnits = EvmVaultTokenService.translateIncomingDecimals(src.decimals, amount);
    const delivered = EvmVaultTokenService.translateOutgoingDecimals(dst.decimals, hubUnits);
    expect(delivered).toBe(100_000_000n);
    expect(data).toContain(delivered.toString(16).padStart(64, '0'));
  });

  // Decode the `(address,uint256,bytes)[]` batch (see encodeContractCalls) and isolate the fee call —
  // the ERC-20 `transfer` whose recipient is FEE_ADDR — so the assertions pin the fee call's own
  // target rather than substring-matching a payload whose delivery call shares the same address.
  const decodeFeeCall = (data: `0x${string}`, feeAmount: bigint) => {
    const [calls] = decodeAbiParameters(parseAbiParameters('(address,uint256,bytes)[]'), data);
    const decoded = calls.map(([target, , cd]) => {
      try {
        const fn = decodeFunctionData({ abi: erc20Abi, data: cd });
        return { target, fn };
      } catch {
        return { target, fn: undefined };
      }
    });
    const feeCalls = decoded.filter(c => c.fn?.functionName === 'transfer' && c.fn.args[0] === FEE_ADDR);
    expect(feeCalls).toHaveLength(1);
    expect(feeCalls[0]?.fn?.args[1]).toBe(feeAmount);
    return { feeTarget: feeCalls[0]?.target as string, targets: decoded.map(c => c.target as string) };
  };

  // The fee-transfer target is the hub-side asset the wallet holds after step 1: the vault after a
  // deposit, the hub asset itself when the source already IS a vault asset (no-deposit path). It was
  // previously initialised from `params.srcToken` — a SPOKE-chain address, wrong on Sonic — kept
  // correct only by the accident that every bridgeable token so far took the deposit branch.
  it('targets the source hub asset — never the spoke token address — for the fee on the no-deposit path, EVM or not', () => {
    const src = realToken(ARBITRUM, 'ARB'); // hubAsset === vault → no-deposit branch
    expect(src.hubAsset.toLowerCase()).toBe(src.vault.toLowerCase());
    const hubToken = sodax.config.getXTokenFromHubAsset(src.hubAsset);
    if (!hubToken) throw new Error('fixture missing: hub XToken for ARB hub asset');
    const dst = { ...hubToken, chainKey: ChainKeys.SONIC_MAINNET };
    const amount = 10n ** 18n;

    const data = sodax.bridge.buildBridgeData(
      {
        srcChainKey: src.chainKey,
        srcAddress: SAMPLE_USER,
        srcToken: src.address,
        amount,
        dstChainKey: ChainKeys.SONIC_MAINNET,
        dstToken: dst.address,
        recipient: SAMPLE_DST,
      },
      src,
      dst,
      { address: FEE_ADDR, percentage: 100 },
    );

    // No deposit → no decimal translation: 100 bps of the raw amount.
    const { feeTarget, targets } = decodeFeeCall(data, amount / 100n);
    expect(feeTarget.toLowerCase()).toBe(src.hubAsset.toLowerCase());
    // The caller-supplied spoke address must appear NOWHERE in a batch executed on Sonic.
    expect(targets.map(t => t.toLowerCase())).not.toContain(src.address.toLowerCase());

    // sodaUSDC@sonic → USDC@arbitrum: same vault, but dst.hubAsset differs from src.hubAsset — the fee
    // asset is the SOURCE hub asset the wallet holds, never anything destination-derived.
    const sonicSrc = realToken(ChainKeys.SONIC_MAINNET, 'sodaUSDC');
    expect(sonicSrc.hubAsset.toLowerCase()).toBe(sonicSrc.vault.toLowerCase());
    const arbDst = realToken(ARBITRUM, 'USDC');
    expect(arbDst.hubAsset.toLowerCase()).not.toBe(sonicSrc.hubAsset.toLowerCase());
    expect(arbDst.vault.toLowerCase()).toBe(sonicSrc.vault.toLowerCase());

    const sonicData = sodax.bridge.buildBridgeData(
      {
        srcChainKey: sonicSrc.chainKey,
        srcAddress: SAMPLE_USER,
        srcToken: sonicSrc.address,
        amount,
        dstChainKey: ARBITRUM,
        dstToken: arbDst.address,
        recipient: SAMPLE_DST,
      },
      sonicSrc,
      arbDst,
      { address: FEE_ADDR, percentage: 100 },
    );

    expect(decodeFeeCall(sonicData, amount / 100n).feeTarget.toLowerCase()).toBe(sonicSrc.hubAsset.toLowerCase());

    // BONK's spoke address is base58; as the fee target it threw `Address … is invalid` out of
    // encodeContractCalls, failing every fee-bearing Solana→hub bridge of a vault-asset token.
    const bonk = realToken(SOLANA, 'BONK');
    expect(bonk.hubAsset.toLowerCase()).toBe(bonk.vault.toLowerCase());
    const bonkHub = sodax.config.getXTokenFromHubAsset(bonk.hubAsset);
    if (!bonkHub) throw new Error('fixture missing: hub XToken for BONK hub asset');
    const bonkDst = { ...bonkHub, chainKey: ChainKeys.SONIC_MAINNET };
    const bonkParams = {
      srcChainKey: bonk.chainKey,
      srcAddress: 'GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi',
      srcToken: bonk.address,
      amount: 10n ** 9n,
      dstChainKey: ChainKeys.SONIC_MAINNET,
      dstToken: bonkDst.address,
      recipient: SAMPLE_DST,
    } as never;

    expect(() =>
      sodax.bridge.buildBridgeData(bonkParams, bonk, bonkDst, { address: FEE_ADDR, percentage: 100 }),
    ).not.toThrow();
  });
});

describe('BridgeService.createBridgeIntent — Stacks raw srcPublicKey guard', () => {
  beforeEach(() => {
    // Reach the guard: both endpoint tokens must resolve so the token invariants pass. The guard
    // sits after the token/dust invariants and before hub-wallet derivation + deposit.
    vi.spyOn(sodax.config, 'getSpokeTokenFromOriginalAssetAddress').mockReturnValue({
      address: STACKS_TOKEN,
      vault: '0xvault',
      symbol: 'aBTC',
      decimals: 8,
      hubAsset: '0x0000000000000000000000000000000000000b7c',
    } as never);
    vi.spyOn(sodax.hubProvider, 'getUserHubWalletAddress').mockResolvedValue(HUB_WALLET);
    vi.spyOn(sodax.bridge, 'buildBridgeData').mockReturnValue('0xdata');
  });

  it('rejects a Stacks raw intent without extras.srcPublicKey and passes a given one through to the deposit', async () => {
    const result = await sodax.bridge.createBridgeIntent(stacksRawBridgeInput());

    const error = expectErr(result, 'VALIDATION_FAILED');
    expect(error.message).toContain('srcPublicKey');

    const srcPublicKey = '025259f813b57dd5c3fcac09776d767a49f6dd77bba5895823b891e31b10a96a5d';
    const depositSpy = vi.spyOn(sodax.spoke, 'deposit').mockResolvedValue({ ok: true, value: { payload: '0xraw' } });

    const passed = await sodax.bridge.createBridgeIntent(stacksRawBridgeInput({ srcPublicKey }));

    expectOk(passed);
    expect(depositSpy).toHaveBeenCalledWith(expect.objectContaining({ srcPublicKey }));
  });
});

// =========================================================================
// createBridgeIntent front-loaded validation invariants (parity with SwapService.createIntent)
// =========================================================================

describe('BridgeService.createBridgeIntent — validation invariants', () => {
  it('rejects a wallet provider of the wrong family and an unregistered spoke chain key up front as VALIDATION_FAILED', async () => {
    // BSC is EVM; a Bitcoin provider (via cast, as a JS consumer might pass) must fail up front as
    // VALIDATION_FAILED rather than routing to a wrong-chain deposit that fails deep as
    // INTENT_CREATION_FAILED.
    const result = await sodax.bridge.createBridgeIntent({
      raw: false,
      walletProvider: mockBtcProvider,
      params: {
        srcAddress: SAMPLE_USER,
        srcChainKey: BSC,
        srcToken: SAMPLE_TOKEN,
        amount: 1_000_000n,
        dstChainKey: ARBITRUM,
        dstToken: SAMPLE_TOKEN,
        recipient: SAMPLE_DST,
      },
      // Deliberate cast: the wrong-family provider above is exactly the case under test.
    } as unknown as BridgeParams<typeof BSC, false>);

    const error = expectErr(result, 'VALIDATION_FAILED');
    expect(error.message).toContain('Invalid wallet provider');

    // Stub token resolution to succeed so the chain-key guard — not the token invariant — is what
    // rejects the unregistered key (reachable via casts / JS consumers).
    vi.spyOn(sodax.config, 'getSpokeTokenFromOriginalAssetAddress').mockReturnValue({
      address: SAMPLE_TOKEN,
      vault: '0xvault',
      symbol: 'X',
    } as never);

    const unregistered = await sodax.bridge.createBridgeIntent({
      raw: true,
      params: {
        srcAddress: SAMPLE_USER,
        srcChainKey: 'unregistered.chain' as SpokeChainKey,
        srcToken: SAMPLE_TOKEN,
        amount: 1_000_000n,
        dstChainKey: BSC,
        dstToken: SAMPLE_TOKEN,
        recipient: SAMPLE_DST,
      },
    } as BridgeParams<SpokeChainKey, true>);

    const unregisteredError = expectErr(unregistered, 'VALIDATION_FAILED');
    expect(unregisteredError.message).toContain('Invalid spoke chain');
  });
});

// =========================================================================
// Sonic-sourced "withdraw directly" — hub-asset token resolution
// =========================================================================
//
// Partner fees are held on Sonic as hub assets (e.g. the BTC hub asset), which have no
// spoke-token entry under the hub chain — their only XToken lives on the native spoke
// (Bitcoin). createBridgeIntent must resolve those by hub-asset address so the withdraw goes
// through instead of throwing `Unsupported spoke chain (sonic) token: <hub asset>`.

describe('BridgeService.createBridgeIntent — Sonic-sourced hub-asset resolution', () => {
  const SONIC = ChainKeys.SONIC_MAINNET;
  // BTC hub asset on Sonic (bitcoinSupportedTokens.BTC.hubAsset) — no Sonic spoke-token entry.
  const BTC_HUB_ASSET = '0xeb0393893b5bf98a50073d6740738b08e575058b' as Address;
  // sodaBTC vault — bitcoinSupportedTokens.BTC.vault.
  const SODA_BTC_VAULT = '0x7A1A5555842Ad2D0eD274d09b5c4406a95799D5d';

  const sonicWithdrawInput = (srcToken: Address, dstToken: Address): BridgeParams<typeof SONIC, false> =>
    ({
      raw: false,
      walletProvider: mockEvmProvider,
      params: {
        srcAddress: SAMPLE_USER,
        srcChainKey: SONIC,
        srcToken,
        amount: 100_000n,
        dstChainKey: SONIC,
        dstToken,
        recipient: SAMPLE_DST,
      },
    }) as BridgeParams<typeof SONIC, false>;

  beforeEach(() => {
    vi.spyOn(sodax.hubProvider, 'getUserHubWalletAddress').mockResolvedValue(HUB_WALLET);
    vi.spyOn(sodax.spoke, 'deposit').mockResolvedValue({ ok: true, value: 'sonictxhash' });
  });

  it('resolves a hub-asset srcToken/dstToken via the hub-asset map, but still rejects an unknown token', async () => {
    const buildSpy = vi.spyOn(sodax.bridge, 'buildBridgeData').mockReturnValue('0xdata');

    const result = await sodax.bridge.createBridgeIntent(sonicWithdrawInput(BTC_HUB_ASSET, BTC_HUB_ASSET));

    expectOk(result);
    // Both endpoints resolved to the BTC descriptor (sodaBTC vault), proving the hub-asset fallback.
    const buildCall = buildSpy.mock.calls[0];
    invariant(buildCall, 'buildBridgeData was not called');
    const [, srcToken, dstToken] = buildCall;
    expect(srcToken.vault.toLowerCase()).toBe(SODA_BTC_VAULT.toLowerCase());
    expect(dstToken.vault.toLowerCase()).toBe(SODA_BTC_VAULT.toLowerCase());

    // An unknown hub token that is neither a Sonic spoke token nor a hub asset is still rejected.
    const unknown = await sodax.bridge.createBridgeIntent(sonicWithdrawInput(SAMPLE_TOKEN, SAMPLE_TOKEN));

    const unknownError = expectErr(unknown);
    expect(unknownError.message).toContain('Unsupported spoke chain');
  });
});

describe('BridgeService.bridge — integration error-path coverage', () => {
  it('forwards an intent failure, wraps a foreign SodaxError, and maps verify and relay failures', async () => {
    // `createBridgeIntent` errors are in CreateBridgeIntentErrorCode (a subset of BridgeOrchestrationErrorCode),
    // so `bridge()` returns the same SodaxError unchanged — no extra wrap, no code rewrite.
    const intentError = new SodaxError('INTENT_CREATION_FAILED', 'spoke deposit reverted', {
      feature: 'bridge',
      context: { srcChainKey: BSC, phase: 'intentCreation' },
    });
    // A code outside BridgeOrchestrationErrorCode fails the `isBridgeOrchestrationError` guard and is wrapped.
    const outOfUnion = new SodaxError('SWAP_RELAY_TIMEOUT' as never, 'foreign code thrown into bridge', {
      feature: 'bridge',
    });
    const created = {
      ok: true,
      value: { tx: '0xspokeTxHash', relayData: { address: HUB_WALLET, payload: '0x' } },
    } as const;
    vi.spyOn(sodax.bridge, 'createBridgeIntent')
      .mockResolvedValueOnce({ ok: false, error: intentError })
      .mockRejectedValueOnce(outOfUnion)
      .mockResolvedValueOnce(created)
      .mockResolvedValueOnce(created);
    const verifyError = new Error('VERIFY_FAILED');
    vi.spyOn(sodax.spoke, 'verifyTxHash')
      .mockResolvedValueOnce({ ok: false, error: verifyError })
      .mockResolvedValueOnce({ ok: true, value: true });
    const relayError = new Error('RELAY_TIMEOUT');
    mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: false, error: relayError });
    const run = () => sodax.bridge.bridge(bridgeInput(BSC, ARBITRUM));

    const forwarded = expectErr(await run());
    // Identity check — the SodaxError must be the *same* instance, not a re-wrapped clone.
    expect(forwarded).toBe(intentError);
    expect(forwarded.code).toBe('INTENT_CREATION_FAILED');
    // Nothing was broadcast, so there is no source tx to keep reading.
    expect(forwarded.context?.srcTxHash).toBeUndefined();

    const wrapped = expectErr(await run(), 'EXECUTION_FAILED', { srcChainKey: BSC, dstChainKey: ARBITRUM });
    expect(wrapped.cause).toBe(outOfUnion);
    // Neither failure reached the relay.
    expect(mocks.relayTxAndWaitPacket).not.toHaveBeenCalled();

    // The original errors stay reachable on `cause` for forensics.
    const verifyFailure = expectErr(await run(), 'TX_VERIFICATION_FAILED', {
      phase: 'verify',
      srcChainKey: BSC,
      dstChainKey: ARBITRUM,
      srcTxHash: '0xspokeTxHash',
    });
    expect(verifyFailure.cause).toBe(verifyError);
    expect(verifyFailure.context?.relayData).toEqual({ address: HUB_WALLET, payload: '0x' });
    expect(mocks.relayTxAndWaitPacket).not.toHaveBeenCalled();

    // Routed through `mapRelayFailureToBridgeError` (unit-tested in relay-error-mapping.test.ts); this pins the wiring.
    const relayFailure = expectErr(await run(), 'RELAY_TIMEOUT', {
      relayCode: 'RELAY_TIMEOUT',
      phase: 'relay',
      srcChainKey: BSC,
      dstChainKey: ARBITRUM,
      srcTxHash: '0xspokeTxHash',
    });
    expect(relayFailure.cause).toBe(relayError);
  });
});

// =========================================================================
// bridge — backend submit-tx flow (bridge.useBackendSubmitTx, default ON).
// Mirrors SwapService.test.ts Batch 7, with bridge deltas: no intent / intent_hash,
// success value is TxHashPair, fallback relays (no post-execution).
// =========================================================================

describe('BridgeService.bridge — backend submit-tx (useBackendSubmitTx)', () => {
  // A separate Sodax instance with backend submit-tx ON (the default). Per-test we stub createBridgeIntent +
  // verifyTxHash on this instance and the backend bridge API it calls (submitTx / getSubmitTxStatus);
  // the module-level `mocks.relayTxAndWaitPacket` covers the client-side fallback path.
  const sodaxBE = new Sodax({ logger: 'silent' });

  // createBridgeIntent (broadcast) succeeds + on-chain verify succeeds, so bridge() reaches the
  // submit/fallback branch. verifyTxHash is only consumed on the fallback path — returned so a test can
  // assert whether it ran.
  const stubCreatedAndVerified = () => {
    vi.spyOn(sodaxBE.bridge, 'createBridgeIntent').mockResolvedValueOnce({
      ok: true,
      value: { tx: '0xspokeTx', relayData: { address: HUB_WALLET, payload: '0x' } },
    });
    return vi.spyOn(sodaxBE.spoke, 'verifyTxHash').mockResolvedValue({ ok: true, value: true });
  };

  // The backend only uses the intent relay and never notifies the MPC relay: a bridge paying out on
  // Tron would burn and never release.
  it('settles an MPC-relay source, or a bridge to an MPC-relay chain, client-side without trying the backend', async () => {
    vi.spyOn(sodaxBE.bridge, 'createBridgeIntent').mockResolvedValue({
      ok: true,
      value: { tx: '0xspokeTx', relayData: { address: HUB_WALLET, payload: '0x' } },
    });
    const submitSpy = vi.spyOn(sodaxBE.api.bridge, 'submitTx');
    const settleSpy = vi
      .spyOn(sodaxBE.spoke, 'settle')
      .mockResolvedValueOnce({ ok: true, value: { srcChainTxHash: '0xspokeTx', dstChainTxHash: '0xHUBMINT' } })
      .mockResolvedValueOnce({ ok: true, value: { srcChainTxHash: '0xspokeTx', dstChainTxHash: 'TronPayout' } });

    const fromTron = await sodaxBE.bridge.bridge(bridgeInput(ChainKeys.TRON_MAINNET, ARBITRUM));

    expect(expectOk(fromTron).dstChainTxHash).toBe('0xHUBMINT');
    expect(settleSpy).toHaveBeenCalledWith(expect.objectContaining({ chainKey: ChainKeys.TRON_MAINNET }));

    const toTron = await sodaxBE.bridge.bridge(bridgeInput(ARBITRUM, ChainKeys.TRON_MAINNET));

    expectOk(toTron);
    expect(settleSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ chainKey: ARBITRUM, dstChainKey: ChainKeys.TRON_MAINNET }),
    );
    expect(submitSpy).not.toHaveBeenCalled();
  });

  it('on backend "executed", returns its TxHashPair without verifying or relaying, threading extras.apiKey', async () => {
    const verifySpy = stubCreatedAndVerified();
    const submitSpy = vi.spyOn(sodaxBE.api.bridge, 'submitTx').mockResolvedValueOnce({
      ok: true,
      value: { success: true, data: { status: 'inserted', message: 'accepted' } },
    });
    const statusSpy = vi.spyOn(sodaxBE.api.bridge, 'getSubmitTxStatus').mockResolvedValueOnce({
      ok: true,
      value: {
        success: true,
        data: {
          txHash: '0xspokeTx',
          srcChainKey: BSC,
          status: 'executed',
          processingAttempts: 1,
          result: { dstIntentTxHash: '0xDST' },
        },
      },
    });

    const result = await sodaxBE.bridge.bridge({
      ...bridgeInput(BSC, ARBITRUM),
      extras: { apiKey: 'per-action-key' },
    });

    const value = expectOk(result);
    expect(value.srcChainTxHash).toBe('0xspokeTx');
    expect(value.dstChainTxHash).toBe('0xDST');
    // The backend owns the relay — the client-side relay must NOT run.
    expect(submitSpy).toHaveBeenCalledOnce();
    expect(mocks.relayTxAndWaitPacket).not.toHaveBeenCalled();
    // Both the POST and the status poll carry the per-action key (as RequestOverrideConfig.apiKey).
    expect(submitSpy.mock.calls[0]?.[1]).toMatchObject({ apiKey: 'per-action-key' });
    expect(statusSpy.mock.calls[0]?.[1]).toMatchObject({ apiKey: 'per-action-key' });
    // Verifying first would delay backend success by the source chain's confirmation wait.
    expect(verifySpy).not.toHaveBeenCalled();
  });

  it('falls back to the client-side relay, verifying exactly once, on a rejected POST or a terminal "failed" status', async () => {
    const verifySpy = stubCreatedAndVerified();
    vi.spyOn(sodaxBE.api.bridge, 'submitTx').mockResolvedValueOnce({
      ok: false,
      error: new SodaxError('EXTERNAL_API_ERROR', 'backend down', { feature: 'backend' }),
    });
    const statusSpy = vi.spyOn(sodaxBE.api.bridge, 'getSubmitTxStatus');
    mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: true, value: { dst_tx_hash: '0xFALLBACKDST' } });

    const result = await sodaxBE.bridge.bridge(bridgeInput(BSC, ARBITRUM, 30_000));

    expect(expectOk(result).dstChainTxHash).toBe('0xFALLBACKDST');
    expect(statusSpy).not.toHaveBeenCalled(); // POST failed before any status polling
    expect(mocks.relayTxAndWaitPacket).toHaveBeenCalledOnce();
    // A backend that fails fast leaves the fallback the SAME full budget a stalled one does — the two
    // paths never share a deadline. The stalled counterpart is asserted below.
    expect(mocks.relayTxAndWaitPacket.mock.calls.at(-1)?.[0]?.timeout).toBe(30_000);
    expect(verifySpy).toHaveBeenCalledOnce();

    mocks.relayTxAndWaitPacket.mockClear();
    stubCreatedAndVerified();
    vi.spyOn(sodaxBE.api.bridge, 'submitTx').mockResolvedValueOnce({
      ok: true,
      value: { success: true, data: { status: 'inserted', message: 'accepted' } },
    });
    vi.spyOn(sodaxBE.api.bridge, 'getSubmitTxStatus').mockResolvedValueOnce({
      ok: true,
      value: {
        success: true,
        data: { txHash: '0xspokeTx', srcChainKey: BSC, status: 'failed', processingAttempts: 1, failureReason: 'boom' },
      },
    });
    mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: true, value: { dst_tx_hash: '0xFALLBACKDST' } });

    const failed = await sodaxBE.bridge.bridge(bridgeInput(BSC, ARBITRUM));

    expect(expectOk(failed).dstChainTxHash).toBe('0xFALLBACKDST');
    expect(mocks.relayTxAndWaitPacket).toHaveBeenCalledOnce();
  });

  /** Backend accepts the submission but never reaches `executed`, so the attempt runs to its full budget. */
  const stubStalledBackend = () => {
    vi.spyOn(sodaxBE.api.bridge, 'submitTx').mockResolvedValueOnce({
      ok: true,
      value: { success: true, data: { status: 'inserted', message: 'accepted' } },
    });
    vi.spyOn(sodaxBE.api.bridge, 'getSubmitTxStatus').mockResolvedValue({
      ok: true,
      value: {
        success: true,
        data: { txHash: '0xspokeTx', srcChainKey: BSC, status: 'pending', processingAttempts: 1 },
      },
    });
  };

  it('gives the fallback a FRESH full timeout after a stalled backend consumed its own', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    try {
      stubCreatedAndVerified();
      stubStalledBackend();
      mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: true, value: { dst_tx_hash: '0xFALLBACKDST' } });

      const overallTimeout = 30_000;
      const bridgePromise = sodaxBE.bridge.bridge(bridgeInput(BSC, ARBITRUM, overallTimeout));
      // Drive the backend attempt past its own deadline so bridge() falls back.
      await vi.advanceTimersByTimeAsync(overallTimeout);
      const result = await bridgePromise;

      expectOk(result);
      // `timeout` is per-attempt: the backend spending all of its own budget must not shorten the relay
      // wait. Sharing one deadline left this at the ~5s floor, which is how a slow chain hit RELAY_TIMEOUT.
      const relayTimeout = mocks.relayTxAndWaitPacket.mock.calls.at(-1)?.[0]?.timeout as number;
      expect(relayTimeout).toBe(overallTimeout);
    } finally {
      vi.useRealTimers();
    }
  });

  it('treats a non-finite caller timeout as the default, and skips the POST when the caller leaves no budget', async () => {
    stubCreatedAndVerified();
    const submitSpy = vi.spyOn(sodaxBE.api.bridge, 'submitTx').mockResolvedValueOnce({
      ok: false,
      error: new SodaxError('EXTERNAL_API_ERROR', 'backend down', { feature: 'backend' }),
    });
    mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: true, value: { dst_tx_hash: '0xFALLBACKDST' } });

    // `?? DEFAULT` does not catch NaN; unresolved it would skip the POST and hand the relay
    // `Math.max(NaN, floor)` = NaN, which reads as an already-expired budget — RELAY_TIMEOUT in
    // milliseconds on a deposit that is live on-chain.
    const result = await sodaxBE.bridge.bridge(bridgeInput(BSC, ARBITRUM, Number.NaN));

    expectOk(result);
    expect(submitSpy).toHaveBeenCalledOnce();
    expect(submitSpy.mock.calls[0]?.[1]).toEqual({ timeout: DEFAULT_BACKEND_API_TIMEOUT });
    expect(mocks.relayTxAndWaitPacket.mock.calls.at(-1)?.[0]?.timeout).toBe(DEFAULT_RELAY_TX_TIMEOUT);

    // A zero budget: firing the POST would only arm an abort at 0ms; the relay still runs on its floor
    // because the deposit has already landed on-chain. The spy stays stubbed so a regression never POSTs live.
    submitSpy.mockClear().mockResolvedValue({
      ok: false,
      error: new SodaxError('EXTERNAL_API_ERROR', 'unreachable', { feature: 'backend' }),
    });
    vi.spyOn(sodaxBE.bridge, 'createBridgeIntent').mockResolvedValueOnce({
      ok: true,
      value: { tx: '0xspokeTx', relayData: { address: HUB_WALLET, payload: '0x' } },
    });
    mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: true, value: { dst_tx_hash: '0xFALLBACKDST' } });

    const noBudget = await sodaxBE.bridge.bridge(bridgeInput(BSC, ARBITRUM, 0));

    expectOk(noBudget);
    expect(submitSpy).not.toHaveBeenCalled();
    expect(mocks.relayTxAndWaitPacket.mock.calls.at(-1)?.[0]?.timeout).toBe(
      IntentRelayApiService.RELAY_FALLBACK_FLOOR_MS,
    );
  });

  it('with the flag off, never touches the backend and raises a sub-floor caller timeout to the relay floor', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    try {
      vi.spyOn(sodax.bridge, 'createBridgeIntent').mockResolvedValueOnce({
        ok: true,
        value: { tx: '0xspokeTx', relayData: { address: HUB_WALLET, payload: '0x' } },
      });
      vi.spyOn(sodax.spoke, 'verifyTxHash').mockResolvedValueOnce({ ok: true, value: true });
      // The module-level `sodax` opts out via `bridge.useBackendSubmitTx: false` → pure client-side flow.
      const submitSpy = vi.spyOn(sodax.api.bridge, 'submitTx');
      mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: true, value: { dst_tx_hash: '0xdstTx' } });

      const result = await sodax.bridge.bridge(bridgeInput(BSC, ARBITRUM, 2_000));

      expectOk(result);
      expect(submitSpy).not.toHaveBeenCalled();
      // The floor deliberately outranks a sub-floor caller `timeout` (matching SwapService): the spoke
      // deposit has already landed, and `relayTxAndWaitPacket` submits before `timeout` bounds the wait.
      expect(mocks.relayTxAndWaitPacket.mock.calls.at(-1)?.[0]?.timeout).toBe(
        IntentRelayApiService.RELAY_FALLBACK_FLOOR_MS,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not let a slow source-chain confirmation eat the relay budget', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    try {
      vi.spyOn(sodax.bridge, 'createBridgeIntent').mockResolvedValueOnce({
        ok: true,
        value: { tx: '0xspokeTx', relayData: { address: HUB_WALLET, payload: '0x' } },
      });
      // A slow source-chain confirmation (Stacks polls for up to its full 120s `maxTimeoutMs`) used to
      // come out of the relay's share, because the fallback's deadline started before `verifyTxHash`.
      vi.spyOn(sodax.spoke, 'verifyTxHash').mockImplementationOnce(async () => {
        vi.setSystemTime(10_000);
        return { ok: true, value: true };
      });
      mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: true, value: { dst_tx_hash: '0xdstTx' } });

      const result = await sodax.bridge.bridge(bridgeInput(BSC, ARBITRUM, 30_000));

      // Verification is now a separate phase, bounded by the chain's own `maxTimeoutMs`, so the relay
      // wait gets the caller's `timeout` in full however long confirmation took.
      expectOk(result);
      expect(mocks.relayTxAndWaitPacket).toHaveBeenCalledOnce();
      expect(mocks.relayTxAndWaitPacket.mock.calls.at(-1)?.[0]?.timeout).toBe(30_000);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('BridgeService.bridge — a source tx shared with another user', () => {
  // The real transport, validators and relay wait run against a stubbed fetch.
  const sodaxShared = new Sodax({ logger: 'silent' });

  /** Runs one bridge against the given backend answers; `calls` lists every request in order. */
  const run = async (
    backend: Omit<SharedTxBackend, 'status'>,
    input: BridgeParams<SpokeChainKey, false> = bridgeInput(BSC, ARBITRUM, 3_000),
  ) => {
    const calls = stubSharedTxFetch(backend, {
      path: 'bridge',
      terminalStatus: 'executed',
      srcChainKey: input.params.srcChainKey,
    });
    vi.spyOn(IntentRelayApiService, 'relayTxAndWaitPacket').mockImplementation(realRelayTxAndWaitPacket);
    vi.spyOn(sodaxShared.bridge, 'createBridgeIntent').mockResolvedValueOnce({
      ok: true,
      value: { tx: SHARED_TX, relayData: { address: HUB_WALLET, payload: MY_DATA } },
    });
    vi.spyOn(sodaxShared.spoke, 'verifyTxHash').mockResolvedValue({ ok: true, value: true });
    const value = expectOk(await sodaxShared.bridge.bridge(input));
    return { hubTxHash: value.dstChainTxHash, calls };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the caller's own hub tx when the backend executed the other user's packet", async () => {
    expect(await run({ packetData: othersPacket(BSC) })).toEqual({
      hubTxHash: MY_HUB_TX,
      calls: ['backend submit', 'backend status', ...RELAYED],
    });
  });

  it("returns the caller's own hub tx when the other user deposited the same data to another hub wallet", async () => {
    const others = myDataPacketTo(BSC, SAMPLE_USER, `0x${'bb'.repeat(32)}`);
    const mine = myDataPacketTo(BSC, HUB_WALLET, MY_HUB_TX);

    expect(await run({ packetData: others, relayPackets: [others, mine] })).toEqual({
      hubTxHash: MY_HUB_TX,
      calls: ['backend submit', 'backend status', ...RELAYED],
    });
  });

  it("returns the caller's own hub tx without reading the status when the backend holds the other user's submission", async () => {
    expect(await run({ rejectSubmit: true })).toEqual({ hubTxHash: MY_HUB_TX, calls: ['backend submit', ...RELAYED] });
  });

  it.each([
    { name: "the caller's own packet", packetData: myPacket(BSC), input: undefined },
    { name: 'no packetData', packetData: undefined, input: undefined },
    {
      name: 'a different payload from a Solana source',
      packetData: othersPacket(SOLANA, MY_HUB_TX),
      input: bridgeInput(SOLANA, ARBITRUM, 3_000),
    },
  ])('finishes on the backend with $name', async ({ packetData, input }) => {
    expect(await run({ packetData }, input)).toEqual({
      hubTxHash: MY_HUB_TX,
      calls: ['backend submit', 'backend status'],
    });
  });
});

// =========================================================================
// Sodax wiring — bridge.useBackendSubmitTx flows into BridgeService,
// and sodax.api.bridge is reachable.
// =========================================================================

describe('Sodax bridge.useBackendSubmitTx wiring', () => {
  it('honours the deprecated swapsOptions / bridgeOptions, with the new keys taking precedence', () => {
    // Pre-existing callers that explicitly turned the flag OFF must keep the client-side path —
    // the default flips to ON only for callers that never set it.
    const legacyOff = new Sodax({
      swapsOptions: { useBackendSubmitTx: false },
      bridgeOptions: { useBackendSubmitTx: false },
    });
    expect(legacyOff.config.swapUseBackendSubmitTx).toBe(false);
    expect(legacyOff.config.bridgeUseBackendSubmitTx).toBe(false);
    expect(legacyOff.swaps.useBackendSubmitTx).toBe(false);
    expect(legacyOff.bridge.useBackendSubmitTx).toBe(false);

    const legacyOn = new Sodax({
      swapsOptions: { useBackendSubmitTx: true },
      bridgeOptions: { useBackendSubmitTx: true },
    });
    expect(legacyOn.swaps.useBackendSubmitTx).toBe(true);
    expect(legacyOn.bridge.useBackendSubmitTx).toBe(true);

    const s = new Sodax({
      swaps: { useBackendSubmitTx: true },
      swapsOptions: { useBackendSubmitTx: false },
      bridge: { useBackendSubmitTx: false },
      bridgeOptions: { useBackendSubmitTx: true },
    });
    expect(s.swaps.useBackendSubmitTx).toBe(true);
    expect(s.bridge.useBackendSubmitTx).toBe(false);
  });
});

// =========================================================================
// buildApproveTxs — spender resolution, the only logic this layer owns
// =========================================================================

describe('BridgeService.buildApproveTxs', () => {
  const SONIC = ChainKeys.SONIC_MAINNET;
  const STELLAR = ChainKeys.STELLAR_MAINNET;
  const rawTx = { from: SAMPLE_USER, to: '0x0', value: 0n, data: '0x' } as never;

  const approveInput = <K extends SpokeChainKey>(srcChainKey: K): BridgeParams<K, true> =>
    ({
      raw: true,
      params: {
        srcAddress: SAMPLE_USER,
        srcChainKey,
        srcToken: SAMPLE_TOKEN,
        amount: 1_000_000n,
        dstChainKey: ARBITRUM,
        dstToken: SAMPLE_TOKEN,
        recipient: SAMPLE_DST,
      },
    }) as BridgeParams<K, true>;

  it("approves the caller's own hub wallet on Sonic and the asset manager on an EVM spoke, for the bridge amount", async () => {
    // Swaps resolves the hub spender synchronously from `solver.intentsContract`; reusing that here
    // would approve the wrong contract and still typecheck.
    vi.spyOn(sodax.bridge.hubProvider, 'getUserHubWalletAddress').mockResolvedValueOnce(HUB_WALLET);
    vi.spyOn(sodax.bridge.spoke, 'buildApproveTxs').mockResolvedValue({ ok: true, value: { approveTx: rawTx } });

    const hub = await sodax.bridge.buildApproveTxs(approveInput(SONIC));

    expect(hub).toEqual({ ok: true, value: { approveTx: rawTx } });
    expect(sodax.bridge.hubProvider.getUserHubWalletAddress).toHaveBeenCalledWith(SAMPLE_USER, SONIC);
    expect(sodax.bridge.spoke.buildApproveTxs).toHaveBeenCalledWith(
      expect.objectContaining({ srcChainKey: SONIC, spender: HUB_WALLET, raw: true }),
    );

    const input = approveInput(BSC);
    const spoke = await sodax.bridge.buildApproveTxs(input);

    expect(spoke).toEqual({ ok: true, value: { approveTx: rawTx } });
    expect(sodax.bridge.spoke.buildApproveTxs).toHaveBeenLastCalledWith(
      expect.objectContaining({
        srcChainKey: BSC,
        spender: sodax.bridge.config.getChainConfig(BSC).addresses.assetManager,
        raw: true,
        token: input.params.srcToken,
        amount: input.params.amount,
        owner: input.params.srcAddress,
      }),
    );
  });

  it('resolves the same spender as approve() does, on both EVM branches', async () => {
    // Pins the property, not the shared call, so an inlined copy of the resolver would fail it.
    vi.spyOn(sodax.bridge.hubProvider, 'getUserHubWalletAddress').mockResolvedValue(HUB_WALLET);
    const buildSpy = vi
      .spyOn(sodax.bridge.spoke, 'buildApproveTxs')
      .mockResolvedValue({ ok: true, value: { approveTx: rawTx } });
    const approveSpy = vi.spyOn(sodax.bridge.spoke, 'approve').mockResolvedValue({ ok: true, value: rawTx });

    for (const chainKey of [SONIC, BSC] as const) {
      await sodax.bridge.buildApproveTxs(approveInput(chainKey));
      await sodax.bridge.approve({ ...approveInput(chainKey), raw: true } as BridgeParams<typeof chainKey, true>);
    }

    const spenderOf = (spy: typeof buildSpy | typeof approveSpy) =>
      spy.mock.calls.map(([args]) => (args as { spender: string }).spender);
    expect(spenderOf(buildSpy)).toEqual(spenderOf(approveSpy));
    expect(spenderOf(buildSpy)).toEqual([HUB_WALLET, sodax.bridge.config.getChainConfig(BSC).addresses.assetManager]);
  });

  it('routes Stellar to the trustline branch without a spender', async () => {
    vi.spyOn(sodax.bridge.spoke, 'buildApproveTxs').mockResolvedValueOnce({ ok: true, value: { approveTx: rawTx } });

    await sodax.bridge.buildApproveTxs(approveInput(STELLAR));

    expect(sodax.bridge.spoke.buildApproveTxs).toHaveBeenCalledWith(
      expect.not.objectContaining({ spender: expect.anything() }),
    );
  });

  it('wraps a spoke failure as SodaxError(APPROVE_FAILED) on the bridge feature, cause preserved', async () => {
    const spokeError = new Error('BUILD_FAILED');
    vi.spyOn(sodax.bridge.spoke, 'buildApproveTxs').mockResolvedValueOnce({ ok: false, error: spokeError });

    const result = await sodax.bridge.buildApproveTxs(approveInput(BSC));

    const error = expectErr(result, 'APPROVE_FAILED');
    expect(error.feature).toBe('bridge');
    expect(error.cause).toBe(spokeError);
  });

  it('rejects an unsupported chain (Solana) and a zero amount rather than building a meaningless approval', async () => {
    const result = await sodax.bridge.buildApproveTxs(approveInput(SOLANA));

    expect(expectErr(result).message).toMatch(/Approval only supported/);

    // A zero amount is refused, matching approve().
    const input = approveInput(BSC);
    const zero = await sodax.bridge.buildApproveTxs({ ...input, params: { ...input.params, amount: 0n } });

    expect(expectErr(zero).message).toMatch(/Amount must be greater than 0/);
  });
});

describe('BridgeService.getDetailedStatus', () => {
  const sodaxBE = new Sodax({ logger: 'silent' });
  const SRC_TX = '0xabc123';
  const DST_TX = '0xdef456';
  const key = { srcChainKey: ARBITRUM, srcTxHash: SRC_TX } as const;

  const statusData = (data: Record<string, unknown>) => ({
    txHash: SRC_TX,
    srcChainKey: ARBITRUM,
    status: 'pending',
    processingAttempts: 1,
    ...data,
  });

  const record = (data: Record<string, unknown>) =>
    vi
      .spyOn(sodaxBE.api.bridge, 'getSubmitTxStatus')
      .mockResolvedValueOnce({ ok: true, value: { success: true, data: statusData(data) } });

  const recordNotFound = () =>
    vi
      .spyOn(sodaxBE.api.bridge, 'getSubmitTxStatus')
      .mockResolvedValueOnce({ ok: true, value: { success: false, data: statusData({}) } });

  const backendFails = (message: string, status: number) =>
    vi.spyOn(sodaxBE.api.bridge, 'getSubmitTxStatus').mockResolvedValueOnce({
      ok: false,
      error: new SodaxError('EXTERNAL_API_ERROR', message, {
        feature: 'backend',
        context: { api: 'bridge', endpoint: '/bridge/submit-tx/status', status },
      }),
    });

  const packets = (data: unknown[]) =>
    mocks.getTransactionPackets.mockResolvedValueOnce({ ok: true, value: { success: true, data } });
  // Carries the identity fields the attribution guard matches on, so the happy paths exercise it.
  // The relay has its own chain numbering, so derive it rather than hardcoding a chain id.
  const RELAY_CHAIN_ID = Number(getIntentRelayChainId(ARBITRUM));
  const HUB_RELAY_CHAIN_ID = Number(getIntentRelayChainId(ChainKeys.SONIC_MAINNET));
  const delivered = [{ status: 'executed', dst_tx_hash: DST_TX, src_tx_hash: SRC_TX, src_chain_id: RELAY_CHAIN_ID }];

  beforeEach(() => {
    mocks.getTransactionPackets.mockReset();
    vi.spyOn(sodaxBE.spoke, 'getHubRelease').mockResolvedValue(undefined);
  });

  describe('with relayData, when the source tx holds several deposits', () => {
    const sharedKey = { srcChainKey: BSC, srcTxHash: SHARED_TX } as const;
    const relayData = { address: HUB_WALLET, payload: MY_DATA } as const;
    const others = othersPacket(BSC);

    it("skips a record that followed another deposit and answers with the caller's packet", async () => {
      record({ status: 'executed', result: { dstIntentTxHash: others.dst_tx_hash, packetData: others } });
      packets([others, myPacket(BSC)]);

      const value = expectOk(await sodaxBE.bridge.getDetailedStatus({ ...sharedKey, relayData }));

      expect(value).toEqual({ source: 'relay', data: myPacket(BSC) });
    });

    it("keeps the record that followed the caller's packet", async () => {
      record({ status: 'executed', result: { dstIntentTxHash: MY_HUB_TX, packetData: myPacket(BSC) } });

      expect(expectOk(await sodaxBE.bridge.getDetailedStatus({ ...sharedKey, relayData })).source).toBe('backend');
      expect(mocks.getTransactionPackets).not.toHaveBeenCalled();
    });

    it("reads as not delivered while only another deposit's packet is", async () => {
      recordNotFound();
      packets([others]);

      expectErr(await sodaxBE.bridge.getDetailedStatus({ ...sharedKey, relayData }), 'LOOKUP_FAILED', {
        reason: DETAILED_STATUS_NOT_DELIVERED,
      });
    });
  });

  it('returns the unmodified submit-tx record without touching the relay, passing a per-request override', async () => {
    const statusSpy = record({ status: 'relaying' });

    const result = await sodaxBE.bridge.getDetailedStatus(key, { apiKey: 'per-action-key' });

    expect(statusSpy).toHaveBeenCalledWith({ txHash: SRC_TX, srcChainKey: ARBITRUM }, { apiKey: 'per-action-key' });

    const value = expectOk(result);
    expect(value.source).toBe('backend');
    invariant(value.source === 'backend', 'narrowing');
    expect(value.data.status).toBe('relaying');
    expect(mocks.getTransactionPackets).not.toHaveBeenCalled();
  });

  it('routes to the relay packet when the backend has no usable record or is unreachable', async () => {
    const cases = [
      // no record exists
      () => backendFails('not found', 404),
      // the record reports a success:false envelope
      () => recordNotFound(),
      // the backend gave up terminally
      () => record({ status: 'failed' }),
      // the backend abandoned the record mid-flight
      () => record({ status: 'relayed', abandonedAt: 'now' }),
      // the backend is unreachable
      () => backendFails('backend unavailable', 503),
    ];
    for (const arrange of cases) {
      arrange();
      packets(delivered);

      const result = await sodaxBE.bridge.getDetailedStatus(key);

      const value = expectOk(result);
      expect(value.source).toBe('relay');
      invariant(value.source === 'relay', 'narrowing');
      expect(value.data.dst_tx_hash).toBe(DST_TX);
    }
  });

  it('never returns an undelivered or unmatched packet, tagging only a miss behind a live backend as budgetable', async () => {
    backendFails('not found', 404);
    packets([
      { status: 'executed', dst_tx_hash: DST_TX, src_tx_hash: '0xsomeoneelse', src_chain_id: RELAY_CHAIN_ID },
      { status: 'validating', dst_tx_hash: '', src_tx_hash: SRC_TX, src_chain_id: RELAY_CHAIN_ID },
    ]);

    expectErr(await sodaxBE.bridge.getDetailedStatus(key), 'LOOKUP_FAILED');

    backendFails('not found', 404);
    packets([]);
    const budgetable = await sodaxBE.bridge.getDetailedStatus(key);

    backendFails('backend unavailable', 503);
    packets([]);
    const unprovable = await sodaxBE.bridge.getDetailedStatus(key);

    const budgetableError = expectErr(budgetable);
    const unprovableError = expectErr(unprovable);
    // A relay miss behind a backend outage proves nothing, so it must not consume a caller's budget.
    expect(budgetableError.context?.reason).toBe(DETAILED_STATUS_NOT_DELIVERED);
    expect(unprovableError.context?.reason).toBeUndefined();
  });

  it('treats a rejected API key (401/403) as terminal instead of degrading', async () => {
    for (const status of [401, 403]) {
      backendFails('rejected', status);

      const result = await sodaxBE.bridge.getDetailedStatus(key);

      const error = expectErr(result, 'LOOKUP_FAILED');
      // Lifted so `isAuthFailure` recognises the wrapped error — it reads `context.status` only.
      expect(error.context?.status).toBe(status);
      expect(isAuthFailure(error)).toBe(true);
      expect(error.context?.reason).toBeUndefined();
    }
    expect(mocks.getTransactionPackets).not.toHaveBeenCalled();
  });

  // An MPC-relay source never produces an intent-relay packet: the relay's deposit record answers instead.
  describe('from an MPC-relay source', () => {
    const tronKey = { srcChainKey: ChainKeys.TRON_MAINNET, srcTxHash: 'ab'.repeat(32) } as const;
    const deposit = (status: DepositRecord['status'], txs: DepositRecord['txs']) =>
      vi
        .spyOn(sodaxBE.spoke, 'getMpcRelayDeposit')
        .mockResolvedValueOnce({ ok: true, value: { depositId: 'id', status, createdAt: 0, txs } });

    it('returns the minted deposit record whole for a bridge to the hub, without asking the intent relay', async () => {
      recordNotFound();
      const hubMint = { chain: 'sonic', hash: DST_TX, ts: 0 };
      deposit('minted', { hubMint });

      const result = await sodaxBE.bridge.getDetailedStatus({ ...tronKey, dstChainKey: ChainKeys.SONIC_MAINNET });

      expect(result).toEqual({
        ok: true,
        value: { source: 'mpcRelay', data: { depositId: 'id', status: 'minted', createdAt: 0, txs: { hubMint } } },
      });
      expect(mocks.getTransactionPackets).not.toHaveBeenCalled();
    });

    it('keeps a hub mint with no destination, or an unminted deposit, a budgetable not-delivered miss', async () => {
      recordNotFound();
      deposit('minted', { hubMint: { chain: 'sonic', hash: DST_TX, ts: 0 } });

      const result = await sodaxBE.bridge.getDetailedStatus(tronKey);

      const error = expectErr(result);
      expect(error.context).toMatchObject({ reason: DETAILED_STATUS_NOT_DELIVERED, hubTxHash: DST_TX });

      recordNotFound();
      deposit('attested', {});

      const unminted = await sodaxBE.bridge.getDetailedStatus(tronKey);

      const unmintedError = expectErr(unminted, 'LOOKUP_FAILED');
      expect(unmintedError.context?.reason).toBe(DETAILED_STATUS_NOT_DELIVERED);
      expect(unmintedError.context?.mpcRelay).toBe(true);
      expect(mocks.getTransactionPackets).not.toHaveBeenCalled();
    });

    describe('to another spoke', () => {
      const toArbitrum = { ...tronKey, dstChainKey: ARBITRUM } as const;
      const onwardPacket = {
        status: 'executed',
        dst_tx_hash: '0xa7b1',
        src_tx_hash: DST_TX,
        src_chain_id: HUB_RELAY_CHAIN_ID,
      };

      beforeEach(() => {
        recordNotFound();
        deposit('minted', { hubMint: { chain: 'sonic', hash: DST_TX, ts: 0 } });
      });

      it('waits for the hub-to-spoke packet — the hub mint alone is not delivered — and answers with it once it lands', async () => {
        packets([]);

        const result = await sodaxBE.bridge.getDetailedStatus(toArbitrum);

        const error = expectErr(result, 'LOOKUP_FAILED');
        expect(error.context?.reason).toBe(DETAILED_STATUS_NOT_DELIVERED);
        expect(error.context?.hubTxHash).toBe(DST_TX);
        expect(error.context?.mpcRelay).toBe(true);

        recordNotFound();
        deposit('minted', { hubMint: { chain: 'sonic', hash: DST_TX, ts: 0 } });
        packets([onwardPacket]);

        const landed = await sodaxBE.bridge.getDetailedStatus(toArbitrum);

        expect(landed).toEqual({ ok: true, value: { source: 'relay', data: onwardPacket } });
      });

      it('never asks the backend, which holds no bridge from Tron and rejects its chain key', async () => {
        vi.restoreAllMocks();
        stubIntentRelay();
        const backend = vi.spyOn(sodaxBE.api.bridge, 'getSubmitTxStatus');
        deposit('minted', { hubMint: { chain: 'sonic', hash: DST_TX, ts: 0 } });
        packets([]);

        const result = await sodaxBE.bridge.getDetailedStatus(toArbitrum);

        expect(backend).not.toHaveBeenCalled();
        const error = expectErr(result, 'LOOKUP_FAILED');
        expect(error.context?.reason).toBe(DETAILED_STATUS_NOT_DELIVERED);
      });

      it('waits for the release when the destination is the source chain, pending until it is paid', async () => {
        const result = await sodaxBE.bridge.getDetailedStatus({ ...tronKey, dstChainKey: ChainKeys.TRON_MAINNET });

        const error = expectErr(result, 'LOOKUP_FAILED');
        expect(error.context).toMatchObject({
          reason: DETAILED_STATUS_NOT_DELIVERED,
          hubTxHash: DST_TX,
          mpcRelay: true,
        });
        expect(sodaxBE.spoke.getHubRelease).toHaveBeenCalledWith(DST_TX);
        expect(mocks.getTransactionPackets).not.toHaveBeenCalled();

        for (const state of ['unpaid', 'failed'] as const) {
          recordNotFound();
          deposit('minted', { hubMint: { chain: 'sonic', hash: DST_TX, ts: 0 } });
          vi.mocked(sodaxBE.spoke.getHubRelease).mockResolvedValueOnce(
            state === 'failed'
              ? { ok: false, error: new Error('rpc down') }
              : { ok: true, value: { depositId: 'release', status: 'submitted', createdAt: 0, txs: {} } },
          );
          const pending = await sodaxBE.bridge.getDetailedStatus({ ...tronKey, dstChainKey: ChainKeys.TRON_MAINNET });
          const pendingError = expectErr(pending, 'LOOKUP_FAILED');
          expect(pendingError.context).toMatchObject({ hubTxHash: DST_TX, mpcRelay: true });
          // An unreadable release is an outage, not a budgetable miss.
          expect(pendingError.context?.reason).toBe(state === 'unpaid' ? DETAILED_STATUS_NOT_DELIVERED : undefined);
        }

        recordNotFound();
        deposit('minted', { hubMint: { chain: 'sonic', hash: DST_TX, ts: 0 } });
        const release = {
          depositId: 'release',
          status: 'submitted',
          createdAt: 0,
          txs: { release: { chain: 'tron', hash: 'tronPayout', ts: 0 } },
        } as const;
        vi.mocked(sodaxBE.spoke.getHubRelease).mockResolvedValueOnce({ ok: true, value: release });
        const paid = await sodaxBE.bridge.getDetailedStatus({ ...tronKey, dstChainKey: ChainKeys.TRON_MAINNET });
        expect(paid).toEqual({ ok: true, value: { source: 'mpcRelay', data: release } });
      });
    });
  });

  // The hub emits a `BridgeRequest` for an MPC-relay payout, so the intent relay has no packet for that leg.
  describe('to an MPC-relay destination', () => {
    const HUB_SOURCE = ChainKeys.SONIC_MAINNET;
    const hubKey = { srcChainKey: HUB_SOURCE, srcTxHash: SRC_TX } as const;
    const release = (txs: DepositRecord['txs']) =>
      vi.mocked(sodaxBE.spoke.getHubRelease).mockResolvedValueOnce({
        ok: true,
        value: { depositId: 'id', status: 'submitted', createdAt: 0, txs },
      });
    const paid = { release: { chain: 'tron', hash: 'tronPayout', ts: 0 } };

    it('answers a hub-source bridge from the release record once paid, and keeps an unpaid one a budgetable miss', async () => {
      recordNotFound();
      packets([]);
      release(paid);

      const result = await sodaxBE.bridge.getDetailedStatus(hubKey);

      expect(sodaxBE.spoke.getHubRelease).toHaveBeenCalledWith(SRC_TX);
      const value = expectOk(result);
      invariant(value.source === 'mpcRelay', 'expected the mpcRelay arm');
      expect(value.data.txs.release?.hash).toBe('tronPayout');

      // The mpcRelay arm stops pollers, so an unpaid release must stay a miss.
      recordNotFound();
      packets([]);
      release({});

      const unpaid = await sodaxBE.bridge.getDetailedStatus(hubKey);

      const unpaidError = expectErr(unpaid, 'LOOKUP_FAILED');
      expect(unpaidError.context?.reason).toBe(DETAILED_STATUS_NOT_DELIVERED);
      expect(unpaidError.context?.mpcRelay).toBe(true);
    });

    it('answers a hub-source bridge from its packet without the receipt, and keeps the packet miss while the receipt is unreadable', async () => {
      recordNotFound();
      packets([{ status: 'executed', dst_tx_hash: DST_TX, src_tx_hash: SRC_TX, src_chain_id: HUB_RELAY_CHAIN_ID }]);

      const result = await sodaxBE.bridge.getDetailedStatus(hubKey);

      const value = expectOk(result);
      expect(value.source).toBe('relay');
      expect(sodaxBE.spoke.getHubRelease).not.toHaveBeenCalled();

      recordNotFound();
      packets([]);
      vi.mocked(sodaxBE.spoke.getHubRelease).mockResolvedValueOnce({ ok: false, error: new Error('no receipt') });

      const unreadable = await sodaxBE.bridge.getDetailedStatus(hubKey);

      const unreadableError = expectErr(unreadable, 'LOOKUP_FAILED');
      expect(unreadableError.context?.reason).toBe(DETAILED_STATUS_NOT_DELIVERED);
      expect(unreadableError.context?.mpcRelay).toBe(false);
    });

    it('keeps retrying a hub-source bridge to an MPC-relay chain while its release cannot be read', async () => {
      packets([]);
      vi.mocked(sodaxBE.spoke.getHubRelease).mockResolvedValueOnce({ ok: false, error: new Error('rpc down') });

      const result = await sodaxBE.bridge.getDetailedStatus({ ...hubKey, dstChainKey: ChainKeys.TRON_MAINNET });

      // No packet can exist for that bridge, so a budgetable packet miss would spend its budget on an outage.
      const error = expectErr(result, 'LOOKUP_FAILED');
      expect(error.context?.reason).toBeUndefined();
      expect(error.context?.mpcRelay).toBe(true);
    });

    it('does not report a spoke-source bridge final when its packet only reached the hub, and answers once paid', async () => {
      recordNotFound();
      packets([{ status: 'executed', dst_tx_hash: DST_TX, src_tx_hash: SRC_TX, src_chain_id: RELAY_CHAIN_ID }]);
      release({});

      const result = await sodaxBE.bridge.getDetailedStatus(key);

      expect(sodaxBE.spoke.getHubRelease).toHaveBeenCalledWith(DST_TX);
      const error = expectErr(result, 'LOOKUP_FAILED');
      expect(error.context?.reason).toBe(DETAILED_STATUS_NOT_DELIVERED);
      expect(error.context?.mpcRelay).toBe(true);
      // The first leg reached the hub, so the release gets a budget of its own.
      expect(error.context?.hubTxHash).toBe(DST_TX);

      recordNotFound();
      packets([{ status: 'executed', dst_tx_hash: DST_TX, src_tx_hash: SRC_TX, src_chain_id: RELAY_CHAIN_ID }]);
      release(paid);

      const answered = await sodaxBE.bridge.getDetailedStatus(key);

      const answeredValue = expectOk(answered);
      invariant(answeredValue.source === 'mpcRelay', 'expected the mpcRelay arm');
      expect(answeredValue.data.txs.release?.hash).toBe('tronPayout');
    });

    it('keeps an unpaid Tron release pending despite a wrong non-MPC destination hint', async () => {
      recordNotFound();
      packets([{ status: 'executed', dst_tx_hash: DST_TX, src_tx_hash: SRC_TX, src_chain_id: RELAY_CHAIN_ID }]);
      vi.mocked(sodaxBE.spoke.getHubRelease).mockResolvedValueOnce({
        ok: true,
        value: {
          depositId: 'id',
          status: 'minted',
          createdAt: 0,
          txs: { hubMint: { chain: 'sonic', hash: DST_TX, ts: 0 } },
        },
      });

      expectErr(await sodaxBE.bridge.getDetailedStatus({ ...key, dstChainKey: BSC }), 'LOOKUP_FAILED', {
        reason: DETAILED_STATUS_NOT_DELIVERED,
        mpcRelay: true,
      });
      expect(sodaxBE.spoke.getHubRelease).toHaveBeenCalledWith(DST_TX);
    });

    it('does not report a spoke-source bridge to an MPC-relay chain final when its hub tx sends no release', async () => {
      recordNotFound();
      packets([{ status: 'executed', dst_tx_hash: DST_TX, src_tx_hash: SRC_TX, src_chain_id: RELAY_CHAIN_ID }]);
      vi.mocked(sodaxBE.spoke.getHubRelease).mockResolvedValueOnce(undefined);

      const result = await sodaxBE.bridge.getDetailedStatus({ ...key, dstChainKey: ChainKeys.TRON_MAINNET });

      const error = expectErr(result, 'LOOKUP_FAILED');
      expect(error.context?.reason).toBe(DETAILED_STATUS_NOT_DELIVERED);
      expect(error.context?.mpcRelay).toBe(true);
      expect(error.context?.hubTxHash).toBe(DST_TX);
    });

    it('keeps retrying when the hub receipt behind a packet is unreadable, unless dstChainKey is off the MPC relay', async () => {
      recordNotFound();
      packets([{ status: 'executed', dst_tx_hash: DST_TX, src_tx_hash: SRC_TX, src_chain_id: RELAY_CHAIN_ID }]);
      vi.mocked(sodaxBE.spoke.getHubRelease).mockResolvedValueOnce({ ok: false, error: new Error('rpc down') });

      const result = await sodaxBE.bridge.getDetailedStatus(key);

      const error = expectErr(result, 'LOOKUP_FAILED');
      expect(error.context?.reason).toBeUndefined();

      recordNotFound();
      packets([{ status: 'executed', dst_tx_hash: DST_TX, src_tx_hash: SRC_TX, src_chain_id: RELAY_CHAIN_ID }]);
      vi.mocked(sodaxBE.spoke.getHubRelease).mockResolvedValueOnce({ ok: false, error: new Error('rpc down') });

      const offMpc = await sodaxBE.bridge.getDetailedStatus({ ...key, dstChainKey: BSC });

      const offMpcValue = expectOk(offMpc);
      invariant(offMpcValue.source === 'relay', 'expected the relay arm');
      expect(offMpcValue.data.dst_tx_hash).toBe(DST_TX);
    });
  });

  it('returns a Result rather than rejecting when a dependency throws', async () => {
    vi.spyOn(sodaxBE.api.bridge, 'getSubmitTxStatus').mockRejectedValueOnce(new Error('boom'));

    expectErr(await sodaxBE.bridge.getDetailedStatus(key), 'LOOKUP_FAILED');
  });
});

describe('BridgeService.createBridgeIntent — small payout to an MPC-relay chain', () => {
  const sodaxBE = new Sodax({ logger: 'silent' });
  // Any non-vault hub asset: each endpoint translates through the 18-dp vault units.
  const hubAsset = '0x2222222222222222222222222222222222222222' as Address;
  const src = { address: SAMPLE_TOKEN, chainKey: ARBITRUM, symbol: 'USDT', decimals: 18, hubAsset };
  const dst = {
    address: String(tronSupportedTokens.USDT.address),
    chainKey: ChainKeys.TRON_MAINNET,
    symbol: 'USDT',
    decimals: 6,
    hubAsset,
  };

  const run = async (amount: bigint, partnerFee?: PartnerFee, destination = dst) => {
    // Private, and the only seam that gives the two endpoints decimals that differ.
    const resolver = sodaxBE.bridge as unknown as { resolveBridgeEndpointToken: (chainKey: string) => unknown };
    vi.spyOn(resolver, 'resolveBridgeEndpointToken').mockImplementation(chainKey =>
      chainKey === ChainKeys.TRON_MAINNET ? destination : src,
    );
    const pastValidation = vi
      .spyOn(sodaxBE.hubProvider, 'getUserHubWalletAddress')
      .mockRejectedValue(new Error('past validation'));
    const input = bridgeInput(ARBITRUM, ChainKeys.TRON_MAINNET);
    const result = await sodaxBE.bridge.createBridgeIntent({
      ...input,
      params: { ...input.params, amount, recipient: TRON_TEST_ADDRESS },
      extras: partnerFee ? { partnerFee } : undefined,
    });
    return { result, pastValidation };
  };

  const expectRefused = ({ result, pastValidation }: Awaited<ReturnType<typeof run>>) => {
    const error = expectErr(result, 'VALIDATION_FAILED');
    expect(error.context?.reason).toBe('mpc-payout-below-minimum');
    expect(pastValidation).not.toHaveBeenCalled();
  };

  it('refuses the converted, post-fee payout at the minimum, or a token without a floor, and passes above it', async () => {
    // The source amount is converted to the payout decimals before the floor applies.
    expectRefused(await run(3n * 10n ** 18n));
    // The floor follows the token, not a custom symbol on it.
    expectRefused(await run(3n * 10n ** 18n, undefined, { ...dst, symbol: 'CUSTOM' }));
    // What arrives after the partner fee is what is checked, not the gross amount.
    expectRefused(await run(31n * 10n ** 17n, { address: SAMPLE_USER, percentage: 500 }));
    // A token address without a floor is refused even when it uses the USDT symbol.
    const noFloor = await run(4n * 10n ** 18n, undefined, { ...dst, address: TRON_TEST_ADDRESS });
    expect(expectErr(noFloor.result).context?.reason).toBe('mpc-payout-minimum-missing');
    expect(noFloor.pastValidation).not.toHaveBeenCalled();
    // However large the source decimals make it look, above the minimum passes.
    expect((await run(4n * 10n ** 18n)).pastValidation).toHaveBeenCalled();
  });
});

// An XRPL account can refuse a release outright, after the hub has already burned the funds.
describe('BridgeService.createBridgeIntent — XRPL recipient', () => {
  const sodaxBE = new Sodax({ logger: 'silent' });
  const XRPL_ADDRESS = 'rBTwLga3i2gz3doX6Gva3MgEV8ZCD8jjah';
  const hubAsset = '0x2222222222222222222222222222222222222222' as Address;
  const src = { address: SAMPLE_TOKEN, chainKey: ARBITRUM, symbol: 'USDC', decimals: 6, hubAsset };
  const dst = {
    address: xrpSupportedTokens.USDC.address,
    chainKey: ChainKeys.XRP_MAINNET,
    symbol: 'USDC',
    decimals: 6,
    hubAsset,
  };

  const run = async (readiness: XrpDestinationReadiness) => {
    // Private, and the only seam that resolves both endpoints without a configured route.
    const resolver = sodaxBE.bridge as unknown as { resolveBridgeEndpointToken: (chainKey: string) => unknown };
    vi.spyOn(resolver, 'resolveBridgeEndpointToken').mockImplementation(chainKey =>
      chainKey === ChainKeys.XRP_MAINNET ? dst : src,
    );
    const checkSpy = vi.spyOn(sodaxBE.spoke.xrp, 'checkDestination').mockResolvedValue(readiness);
    const pastValidation = vi
      .spyOn(sodaxBE.hubProvider, 'getUserHubWalletAddress')
      .mockRejectedValue(new Error('past validation'));
    const input = bridgeInput(ARBITRUM, ChainKeys.XRP_MAINNET);
    const result = await sodaxBE.bridge.createBridgeIntent({
      ...input,
      params: { ...input.params, amount: 5_000_000n, recipient: XRPL_ADDRESS },
    });
    return { result, pastValidation, checkSpy };
  };

  it('refuses a bridge to an XRPL account that cannot receive the release, and passes one that can', async () => {
    const { result, pastValidation, checkSpy } = await run({ ready: false, reason: 'destination_tag_required' });

    const error = expectErr(result, 'VALIDATION_FAILED');
    expect(error.context).toMatchObject({ field: 'recipient', reason: 'xrpl-destination_tag_required' });
    expect(checkSpy).toHaveBeenCalledWith(expect.objectContaining({ address: XRPL_ADDRESS, token: dst.address }));
    expect(pastValidation).not.toHaveBeenCalled();

    expect((await run({ ready: true })).pastValidation).toHaveBeenCalled();
  });
});

describe('BridgeService.createBridgeIntent — Hedera recipient', () => {
  const sodaxBE = new Sodax({ logger: 'silent' });
  const hubAsset = '0x2222222222222222222222222222222222222222' as Address;
  const src = { address: SAMPLE_TOKEN, chainKey: ARBITRUM, symbol: 'USDC', decimals: 6, hubAsset };
  const dst = { ...hederaSupportedTokens.USDC, chainKey: ChainKeys.HEDERA_MAINNET, hubAsset };

  const run = async (ready: boolean) => {
    // Resolve a shared bridge route without relying on backend configuration.
    const resolver = sodaxBE.bridge as unknown as { resolveBridgeEndpointToken: (chainKey: string) => unknown };
    vi.spyOn(resolver, 'resolveBridgeEndpointToken').mockImplementation(chainKey =>
      chainKey === ChainKeys.HEDERA_MAINNET ? dst : src,
    );
    const checkSpy = vi
      .spyOn(sodaxBE.spoke.hedera, 'checkDestination')
      .mockResolvedValue(ready ? { ready: true } : { ready: false, reason: 'not_associated' });
    vi.spyOn(sodaxBE.hubProvider, 'getUserHubWalletAddress').mockResolvedValue(HUB_WALLET);
    vi.spyOn(sodaxBE.bridge, 'buildBridgeData').mockReturnValue('0x');
    const depositSpy = vi.spyOn(sodaxBE.spoke, 'deposit').mockResolvedValue({ ok: true, value: '0xdeposit' });
    const input = bridgeInput(ARBITRUM, ChainKeys.HEDERA_MAINNET);
    const result = await sodaxBE.bridge.createBridgeIntent({
      ...input,
      params: { ...input.params, dstToken: dst.address },
    });
    return { result, checkSpy, depositSpy };
  };

  it('refuses an unassociated Hedera recipient before depositing on the source chain', async () => {
    const { result, checkSpy, depositSpy } = await run(false);

    expect(depositSpy).not.toHaveBeenCalled();
    invariant(!result.ok, 'expected a refusal');
    expect(result.error.code).toBe('VALIDATION_FAILED');
    expect(result.error.context).toMatchObject({ reason: 'hedera-not_associated' });
    expect(checkSpy).toHaveBeenCalledWith(expect.objectContaining({ address: SAMPLE_DST, token: dst.address }));
  });

  it('deposits on the source chain for an associated Hedera recipient', async () => {
    const { result, checkSpy, depositSpy } = await run(true);

    expect(result.ok).toBe(true);
    expect(checkSpy).toHaveBeenCalledWith(expect.objectContaining({ address: SAMPLE_DST, token: dst.address }));
    expect(depositSpy).toHaveBeenCalledOnce();
  });
});

describe('BridgeService.createBridgeIntent — Stellar and NEAR recipients', () => {
  const sodaxBE = new Sodax({ logger: 'silent' });
  const hubAsset = '0x2222222222222222222222222222222222222222' as Address;
  const src = { address: SAMPLE_TOKEN, chainKey: ARBITRUM, symbol: 'USDC', decimals: 6, hubAsset };
  const STELLAR = ChainKeys.STELLAR_MAINNET;
  const NEAR = ChainKeys.NEAR_MAINNET;
  const STELLAR_ADDRESS = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
  const NEAR_ACCOUNT = 'alice.near';

  const run = async (dstChainKey: typeof STELLAR | typeof NEAR, recipient: string) => {
    const dst = { address: 'dst-token', chainKey: dstChainKey, symbol: 'USDC', decimals: 6, hubAsset };
    // Resolve a shared bridge route without relying on backend configuration.
    const resolver = sodaxBE.bridge as unknown as { resolveBridgeEndpointToken: (chainKey: string) => unknown };
    vi.spyOn(resolver, 'resolveBridgeEndpointToken').mockImplementation(chainKey =>
      chainKey === dstChainKey ? dst : src,
    );
    const depositSpy = vi.spyOn(sodaxBE.spoke, 'deposit');
    const input = bridgeInput(ARBITRUM, dstChainKey);
    const result = await sodaxBE.bridge.createBridgeIntent({
      ...input,
      params: { ...input.params, dstToken: dst.address, recipient },
    });
    return { result, depositSpy };
  };

  it('refuses a Stellar recipient without a trustline before depositing on the source chain', async () => {
    const checkSpy = vi
      .spyOn(sodaxBE.spoke.stellar, 'checkDestination')
      .mockResolvedValue({ ready: false, reason: 'no_trustline' });

    const { result, depositSpy } = await run(STELLAR, STELLAR_ADDRESS);

    const error = expectErr(result, 'VALIDATION_FAILED');
    expect(error.context).toMatchObject({ field: 'recipient', reason: 'stellar-no_trustline' });
    expect(checkSpy).toHaveBeenCalledWith(expect.objectContaining({ address: STELLAR_ADDRESS, token: 'dst-token' }));
    expect(depositSpy).not.toHaveBeenCalled();
  });

  it('refuses a NEAR recipient without storage registration before depositing on the source chain', async () => {
    const registered = vi.spyOn(sodaxBE.spoke.near, 'isStorageRegistered').mockResolvedValue(false);

    const { result, depositSpy } = await run(NEAR, NEAR_ACCOUNT);

    const error = expectErr(result, 'VALIDATION_FAILED');
    expect(error.context).toMatchObject({ field: 'recipient', reason: 'near-storage_unregistered' });
    expect(registered).toHaveBeenCalledWith('dst-token', NEAR_ACCOUNT);
    expect(depositSpy).not.toHaveBeenCalled();
  });
});

describe('BridgeService.getApprovalStrategy and bridgeWithApproval', () => {
  const RAW_APPROVE: EvmRawTransaction = { from: SAMPLE_USER, to: HUB_WALLET, value: 0n, data: '0x095ea7b3' };
  const RAW_DEPOSIT: EvmRawTransaction = { from: SAMPLE_USER, to: HUB_WALLET, value: 0n, data: '0xdeadbeef' };
  const RELAY_DATA = { address: HUB_WALLET, payload: '0x' as const };
  const BSC_CHAIN_ID = 56;
  const confirmedBatch: EvmBatchResult = {
    status: 'success',
    statusCode: 200,
    atomic: true,
    receipts: [{ transactionHash: '0xbatchTx', status: 'success' }],
  };

  const makeBatchProvider = (support: EvmAtomicBatchSupport = 'supported') => ({
    chainType: 'EVM' as const,
    getWalletAddress: vi.fn<IEvmWalletProvider['getWalletAddress']>(),
    sendTransaction: vi.fn<IEvmWalletProvider['sendTransaction']>(),
    waitForTransactionReceipt: vi.fn<IEvmWalletProvider['waitForTransactionReceipt']>(),
    getAtomicBatchSupport: vi.fn(async (_chainId: number) => support),
    sendAtomicBatch: vi.fn(
      async (_txs: readonly EvmRawTransaction[], _options: { expectedChainId: number }) => 'batch-1',
    ),
    waitForBatch: vi.fn(async (_batchId: string) => confirmedBatch),
  });

  const input = (
    walletProvider: IEvmWalletProvider,
    srcChainKey: SpokeChainKey = BSC,
    allowAccountUpgrade?: boolean,
  ): BridgeWithApprovalParams<SpokeChainKey> => ({
    ...bridgeInput(srcChainKey, ARBITRUM),
    walletProvider,
    allowAccountUpgrade,
  });
  const allowance = (valid: boolean) =>
    vi.spyOn(sodax.bridge, 'isAllowanceValid').mockResolvedValue({ ok: true, value: valid });
  const stubCreate = () =>
    vi
      .spyOn(sodax.bridge, 'createBridgeIntent')
      .mockImplementation(
        async ({ raw }) =>
          ({ ok: true, value: { tx: raw ? RAW_DEPOSIT : '0xspokeTx', relayData: RELAY_DATA } }) as never,
      );
  const stubCompletion = () => {
    vi.spyOn(sodax.spoke, 'verifyTxHash').mockResolvedValue({ ok: true, value: true });
    mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: true, value: { dst_tx_hash: '0xDST' } });
  };

  describe('getApprovalStrategy', () => {
    it('needs no approval when the allowance covers the amount, batches on an EIP-5792 EVM spoke, else goes sequential', async () => {
      const covered = allowance(true);
      await expect(sodax.bridge.getApprovalStrategy(input(makeBatchProvider()))).resolves.toEqual({
        ok: true,
        value: 'not-required',
      });

      covered.mockResolvedValue({ ok: true, value: false });
      const wallet = makeBatchProvider('ready');
      await expect(sodax.bridge.getApprovalStrategy(input(wallet))).resolves.toEqual({
        ok: true,
        value: 'atomic-batch',
      });
      expect(wallet.getAtomicBatchSupport).toHaveBeenCalledWith(BSC_CHAIN_ID);

      // A ready wallet stays sequential when the upgrade is not allowed, and the hub always does.
      await expect(sodax.bridge.getApprovalStrategy(input(makeBatchProvider('ready'), BSC, false))).resolves.toEqual({
        ok: true,
        value: 'sequential',
      });
      await expect(
        sodax.bridge.getApprovalStrategy(input(makeBatchProvider(), ChainKeys.SONIC_MAINNET)),
      ).resolves.toEqual({ ok: true, value: 'sequential' });
    });

    it('keeps invalid params a VALIDATION_FAILED, as bridge() reports them, and a failed allowance read ALLOWANCE_CHECK_FAILED', async () => {
      const result = await sodax.bridge.getApprovalStrategy({
        ...input(makeBatchProvider()),
        params: { ...input(makeBatchProvider()).params, amount: 0n },
      });
      const error = expectErr(result, 'VALIDATION_FAILED');
      expect(error.context).toMatchObject({ field: 'amount', action: 'bridgeWithApproval' });

      vi.spyOn(sodax.bridge, 'isAllowanceValid').mockResolvedValueOnce({
        ok: false,
        error: new SodaxError('ALLOWANCE_CHECK_FAILED', 'rpc down', { feature: 'bridge' }),
      });
      const allowanceFailure = await sodax.bridge.getApprovalStrategy(input(makeBatchProvider()));
      const allowanceFailureError = expectErr(allowanceFailure, 'ALLOWANCE_CHECK_FAILED');
      expect(allowanceFailureError.context?.action).toBe('bridgeWithApproval');
    });
  });

  describe('bridgeWithApproval', () => {
    it('sends approve + deposit as one batch — any allowance reset first — and relays the batch tx', async () => {
      allowance(false);
      vi.spyOn(sodax.bridge, 'buildApproveTxs').mockResolvedValueOnce({ ok: true, value: { approveTx: RAW_APPROVE } });
      const createSpy = stubCreate();
      const approveSpy = vi.spyOn(sodax.bridge, 'approve');
      stubCompletion();
      const wallet = makeBatchProvider();

      const result = await sodax.bridge.bridgeWithApproval(input(wallet));

      expect(result).toEqual({
        ok: true,
        value: { srcChainTxHash: '0xbatchTx', dstChainTxHash: '0xDST', approvalStrategy: 'atomic-batch' },
      });
      expect(wallet.sendAtomicBatch).toHaveBeenCalledWith([RAW_APPROVE, RAW_DEPOSIT], {
        expectedChainId: BSC_CHAIN_ID,
      });
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ raw: true }));
      expect(approveSpy).not.toHaveBeenCalled();

      const RAW_RESET = { ...RAW_APPROVE, data: '0x00' as const };
      vi.spyOn(sodax.bridge, 'buildApproveTxs').mockResolvedValueOnce({
        ok: true,
        value: { resetTx: RAW_RESET, approveTx: RAW_APPROVE },
      });
      stubCompletion();

      await sodax.bridge.bridgeWithApproval(input(wallet));

      expect(wallet.sendAtomicBatch.mock.calls[1]?.[0]).toEqual([RAW_RESET, RAW_APPROVE, RAW_DEPOSIT]);
    });

    it('approves separately when the wallet refuses the batch before signing', async () => {
      allowance(false);
      vi.spyOn(sodax.bridge, 'buildApproveTxs').mockResolvedValueOnce({ ok: true, value: { approveTx: RAW_APPROVE } });
      const createSpy = stubCreate();
      const approveSpy = vi.spyOn(sodax.bridge, 'approve').mockResolvedValueOnce({ ok: true, value: '0xapproveTx' });
      vi.spyOn(sodax.spoke, 'waitForTxReceipt').mockResolvedValueOnce({
        ok: true,
        value: { status: 'success', receipt: {} as never },
      });
      stubCompletion();
      const wallet = makeBatchProvider();
      wallet.sendAtomicBatch.mockRejectedValueOnce(new AtomicityNotSupportedError(new Error('no atomicity')));

      const result = await sodax.bridge.bridgeWithApproval(input(wallet));

      expect(expectOk(result).approvalStrategy).toBe('sequential');
      expect(expectOk(result).srcChainTxHash).toBe('0xspokeTx');
      expect(approveSpy).toHaveBeenCalledOnce();
      // The batch path already built the deposit, so the fallback skips a second unsigned build.
      expect(createSpy).toHaveBeenCalledTimes(2);
    });

    it("returns bridge()'s own error once the deposit is broadcast", async () => {
      allowance(true);
      stubCreate();
      vi.spyOn(sodax.spoke, 'verifyTxHash').mockResolvedValue({ ok: true, value: true });
      mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: false, error: new Error('RELAY_TIMEOUT') });

      const result = await sodax.bridge.bridgeWithApproval(input(makeBatchProvider()));

      const error = expectErr(result, 'RELAY_TIMEOUT');
      expect(error.context?.phase).toBe('relay');
      expect(error.context?.action).not.toBe('bridgeWithApproval');
      expect(error.context?.approvalStrategy).toBeUndefined();
    });

    it('never relays or resends a batch that was sent but not confirmed, having waited at least the default', async () => {
      allowance(false);
      vi.spyOn(sodax.bridge, 'buildApproveTxs').mockResolvedValueOnce({ ok: true, value: { approveTx: RAW_APPROVE } });
      stubCreate();
      const approveSpy = vi.spyOn(sodax.bridge, 'approve');
      const wallet = makeBatchProvider();
      wallet.waitForBatch.mockRejectedValueOnce(new Error('timed out'));

      // A short relay timeout must not cut the batch wait short: that reports a landing batch as unconfirmed.
      const result = await sodax.bridge.bridgeWithApproval({ ...input(wallet), timeout: 0 });

      expect(wallet.waitForBatch).toHaveBeenCalledWith('batch-1', { timeout: DEFAULT_RELAY_TX_TIMEOUT });
      const error = expectErr(result, 'TX_VERIFICATION_FAILED');
      expect(error.context).toMatchObject({
        reason: ATOMIC_BATCH_UNCONFIRMED,
        batchId: 'batch-1',
        action: 'bridgeWithApproval',
      });
      expect(approveSpy).not.toHaveBeenCalled();
      expect(mocks.relayTxAndWaitPacket).not.toHaveBeenCalled();
    });

    it('approves, waits, then deposits on a wallet that cannot batch or a Stellar source', async () => {
      allowance(false);
      const createSpy = stubCreate();
      vi.spyOn(sodax.bridge, 'approve').mockResolvedValueOnce({ ok: true, value: '0xapproveTx' });
      const waitSpy = vi.spyOn(sodax.spoke, 'waitForTxReceipt').mockResolvedValueOnce({
        ok: true,
        value: { status: 'success', receipt: {} as never },
      });
      stubCompletion();

      const result = await sodax.bridge.bridgeWithApproval(input(mockEvmProvider));

      expect(expectOk(result).approvalStrategy).toBe('sequential');
      expect(waitSpy).toHaveBeenCalledWith({ txHash: '0xapproveTx', chainKey: BSC });
      expect(createSpy.mock.calls[0]?.[0]).toMatchObject({ raw: true });
      expect(createSpy.mock.calls[1]?.[0]).toMatchObject({ raw: false });

      createSpy.mockClear();
      const approveSpy = vi.spyOn(sodax.bridge, 'approve').mockResolvedValueOnce({ ok: true, value: '0xtrustline' });
      waitSpy.mockResolvedValueOnce({ ok: true, value: { status: 'success', receipt: {} as never } });
      stubCompletion();

      const stellar = await sodax.bridge.bridgeWithApproval({
        ...input(mockEvmProvider, ChainKeys.STELLAR_MAINNET),
        walletProvider: { chainType: 'STELLAR' } as never,
      });

      expect(expectOk(stellar).approvalStrategy).toBe('sequential');
      expect(approveSpy).toHaveBeenCalledTimes(2);
      expect(waitSpy).toHaveBeenLastCalledWith({ txHash: '0xtrustline', chainKey: ChainKeys.STELLAR_MAINNET });
      expect(createSpy.mock.calls.map(([call]) => call.raw)).toEqual([true, false]);
    });

    it('does not deposit over an approval that did not confirm', async () => {
      allowance(false);
      const createSpy = stubCreate();
      vi.spyOn(sodax.bridge, 'approve').mockResolvedValueOnce({ ok: true, value: '0xapproveTx' });
      vi.spyOn(sodax.spoke, 'waitForTxReceipt').mockResolvedValueOnce({
        ok: true,
        value: { status: 'failure', error: new Error('reverted') },
      });

      const result = await sodax.bridge.bridgeWithApproval(input(mockEvmProvider));

      const error = expectErr(result, 'APPROVE_FAILED');
      expect(error.context).toMatchObject({
        reason: 'approve-not-confirmed',
        approveTxHash: '0xapproveTx',
        approvalStrategy: 'sequential',
      });
      // Only the unsigned preflight build ran; no deposit went out over the failed approval.
      expect(createSpy).toHaveBeenCalledOnce();
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ raw: true }));
    });

    it('asks for no approval when the deposit cannot be built', async () => {
      allowance(false);
      const invalid = new SodaxError('VALIDATION_FAILED', 'Unsupported destination token', { feature: 'bridge' });
      vi.spyOn(sodax.bridge, 'createBridgeIntent').mockResolvedValueOnce({ ok: false, error: invalid });
      const approveSpy = vi.spyOn(sodax.bridge, 'approve');

      const result = await sodax.bridge.bridgeWithApproval(input(mockEvmProvider));

      const error = expectErr(result, 'VALIDATION_FAILED');
      expect(error.context?.approvalStrategy).toBe('sequential');
      expect(approveSpy).not.toHaveBeenCalled();
    });

    it('bridges straight away when no approval is needed', async () => {
      allowance(true);
      const createSpy = stubCreate();
      const buildSpy = vi.spyOn(sodax.bridge, 'buildApproveTxs');
      const approveSpy = vi.spyOn(sodax.bridge, 'approve');
      stubCompletion();

      const result = await sodax.bridge.bridgeWithApproval(input(makeBatchProvider()));

      expect(expectOk(result)).toMatchObject({
        srcChainTxHash: '0xspokeTx',
        approvalStrategy: 'not-required',
      });
      expect(createSpy).toHaveBeenCalledOnce();
      expect(buildSpy).not.toHaveBeenCalled();
      expect(approveSpy).not.toHaveBeenCalled();
    });
  });
  describe('bridgeWithApproval — resuming an unconfirmed batch', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const stubResumeRelay = () => {
      mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: true, value: { dst_tx_hash: '0xDST' } });
    };
    const resumeToTron = (wallet: ReturnType<typeof makeBatchProvider>) =>
      sodax.bridge.bridgeWithApproval({
        ...bridgeInput(BSC, ChainKeys.TRON_MAINNET),
        walletProvider: wallet,
        resumeBatchId: 'batch-1',
      });
    const resume = (wallet: ReturnType<typeof makeBatchProvider>) =>
      sodax.bridge.bridgeWithApproval({ ...input(wallet), resumeBatchId: 'batch-1' });

    it('finishes a batch that confirms after the first wait, without sending anything again', async () => {
      allowance(false);
      vi.spyOn(sodax.bridge, 'buildApproveTxs').mockResolvedValueOnce({ ok: true, value: { approveTx: RAW_APPROVE } });
      const createSpy = stubCreate();
      const approveSpy = vi.spyOn(sodax.bridge, 'approve');
      const wallet = makeBatchProvider();
      wallet.waitForBatch.mockRejectedValueOnce(new Error('Timed out while waiting for call bundle'));

      const first = await sodax.bridge.bridgeWithApproval(input(wallet));
      const firstError = expectErr(first);
      expect(firstError.context).toMatchObject({ reason: ATOMIC_BATCH_UNCONFIRMED, batchId: 'batch-1', callCount: 2 });

      stubResumeRelay();
      const result = await resume(wallet);

      expect(result).toEqual({
        ok: true,
        value: { srcChainTxHash: '0xbatchTx', dstChainTxHash: '0xDST', approvalStrategy: 'atomic-batch' },
      });
      expect(wallet.sendAtomicBatch).toHaveBeenCalledOnce();
      expect(createSpy).toHaveBeenCalledOnce();
      expect(approveSpy).not.toHaveBeenCalled();
      expect(wallet.waitForBatch).toHaveBeenLastCalledWith('batch-1', { timeout: DEFAULT_RELAY_TX_TIMEOUT });
      // The relayData was lost with the first call, so the depositing wallet identifies the packet.
      expect(mocks.relayTxAndWaitPacket).toHaveBeenCalledOnce();
      expect(mocks.relayTxAndWaitPacket.mock.calls[0]?.[0]).toEqual({
        srcTxHash: '0xbatchTx',
        srcAddress: SAMPLE_USER,
        chainKey: BSC,
        relayerApiEndpoint: sodax.config.relay.relayerApiEndpoint,
        timeout: DEFAULT_RELAY_TX_TIMEOUT,
      });
    });

    it.each(resumePacketCases(BSC, SAMPLE_USER))('returns my own hub tx when the source tx holds $name', async ({
      relayPackets,
    }) => {
      const calls = stubSharedTxFetch(
        { relayPackets },
        { path: 'bridge', terminalStatus: 'executed', srcChainKey: BSC },
      );
      vi.spyOn(IntentRelayApiService, 'relayTxAndWaitPacket').mockImplementation(realRelayTxAndWaitPacket);
      const wallet = makeBatchProvider();
      wallet.waitForBatch.mockResolvedValueOnce({
        ...confirmedBatch,
        receipts: [{ transactionHash: SHARED_TX, status: 'success' }],
      });

      const value = expectOk(await resume(wallet));

      expect(value.dstChainTxHash).toBe(MY_HUB_TX);
      expect(calls).toEqual(RELAYED);
    });

    it('stays unconfirmed while the batch is still pending, keeping the call count, after waiting at least the default', async () => {
      const wallet = makeBatchProvider();
      wallet.waitForBatch.mockRejectedValueOnce(new Error('Timed out while waiting for call bundle'));

      const result = await sodax.bridge.bridgeWithApproval({
        ...input(wallet),
        resumeBatchId: 'batch-1',
        resumeBatchCallCount: 2,
        timeout: 0,
      });

      expect(wallet.waitForBatch).toHaveBeenCalledWith('batch-1', { timeout: DEFAULT_RELAY_TX_TIMEOUT });

      const error = expectErr(result, 'TX_VERIFICATION_FAILED');
      expect(error.context).toMatchObject({
        reason: ATOMIC_BATCH_UNCONFIRMED,
        batchId: 'batch-1',
        callCount: 2,
        action: 'bridgeWithApproval',
      });
      expect(wallet.sendAtomicBatch).not.toHaveBeenCalled();
      expect(mocks.relayTxAndWaitPacket).not.toHaveBeenCalled();
    });

    it('keeps the deposit tx on a relay timeout or a rejected submission, so the bridge can be resumed or tracked', async () => {
      const wallet = makeBatchProvider();
      mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: false, error: new Error('RELAY_TIMEOUT') });

      const result = await resume(wallet);

      const error = expectErr(result, 'RELAY_TIMEOUT');
      expect(error.context).toMatchObject({
        srcTxHash: '0xbatchTx',
        action: 'bridgeWithApproval',
      });

      mocks.relayTxAndWaitPacket.mockResolvedValueOnce({ ok: false, error: new Error('SUBMIT_TX_FAILED') });

      const rejected = await resume(wallet);

      const rejectedError = expectErr(rejected, 'TX_SUBMIT_FAILED');
      expect(rejectedError.context?.srcTxHash).toBe('0xbatchTx');
    });

    it('releases the payout of a resumed batch to Tron, keeping the deposit tx if the release fails or reverts', async () => {
      const wallet = makeBatchProvider();
      stubResumeRelay();
      const release = vi
        .spyOn(sodax.bridge.spoke, 'settleHubRelease')
        .mockResolvedValueOnce({ ok: true, value: { srcChainTxHash: '0xDST', dstChainTxHash: 'tronPayout' } });

      const result = await resumeToTron(wallet);

      expect(release).toHaveBeenCalledWith('0xDST', ChainKeys.TRON_MAINNET, DEFAULT_RELAY_TX_TIMEOUT);
      expect(result).toEqual({
        ok: true,
        value: { srcChainTxHash: '0xbatchTx', dstChainTxHash: 'tronPayout', approvalStrategy: 'atomic-batch' },
      });

      stubResumeRelay();
      release.mockResolvedValueOnce({ ok: false, error: { phase: 'relay', cause: new Error('RELAY_TIMEOUT') } });

      const notLanded = await resumeToTron(wallet);

      const notLandedError = expectErr(notLanded, 'RELAY_TIMEOUT');
      expect(notLandedError.context?.srcTxHash).toBe('0xbatchTx');

      stubResumeRelay();
      vi.spyOn(sodax.bridge.spoke, 'settleHubRelease').mockResolvedValueOnce({
        ok: false,
        error: { phase: 'verification', cause: new Error('hub tx 0xDST reverted') },
      });

      const reverted = await resumeToTron(wallet);

      const revertedError = expectErr(reverted, 'TX_VERIFICATION_FAILED');
      expect(revertedError.context?.srcTxHash).toBe('0xbatchTx');
    });

    it('rejects resuming with a wallet that cannot batch', async () => {
      const result = await sodax.bridge.bridgeWithApproval({ ...input(mockEvmProvider), resumeBatchId: 'batch-1' });

      expectErr(result, 'VALIDATION_FAILED');
      expect(mocks.relayTxAndWaitPacket).not.toHaveBeenCalled();
    });
  });
});

describe('BridgeService.getBridgeableAmount — vault steps on the hub', () => {
  const arbUsdt = realToken(ARBITRUM, 'USDT');
  const bscUsdt = realToken(BSC, 'USDT');
  const sonicUsdt = realToken(ChainKeys.SONIC_MAINNET, 'USDT');
  const sodaUsdt = realToken(ChainKeys.SONIC_MAINNET, 'sodaUSDT');
  const key = (token: typeof arbUsdt) => token.hubAsset.toLowerCase();

  // Mainnet values from 2026-11-23.
  const ARB_CAP = 100_000_000_000n;
  const ARB_RESERVE = 2_728_893_255n;
  const ARB_ROOM = ARB_CAP - ARB_RESERVE;
  const SONIC_USDT_RESERVE = 80_249_988n;
  const BSC_RESERVE = 14_676n * 10n ** 18n;

  let infos: Record<string, TokenInfo>;
  let balances: Record<string, bigint>;

  const info = (decimals: number, maxDeposit: bigint, isSupported = true): TokenInfo => ({
    decimals,
    depositFee: 0n,
    withdrawalFee: 0n,
    maxDeposit,
    isSupported,
  });
  const limit = (amount: bigint, decimals: number, type: BridgeLimit['type']) => ({
    ok: true,
    value: { amount, decimals, type },
  });

  beforeEach(() => {
    infos = {
      [key(arbUsdt)]: info(6, ARB_CAP),
      [key(bscUsdt)]: info(18, 50_000n * 10n ** 18n),
      [key(sonicUsdt)]: info(6, 500_000_000_000n),
      [key(sodaUsdt)]: info(18, 0n, false),
    };
    balances = {
      [key(arbUsdt)]: ARB_RESERVE,
      [key(bscUsdt)]: BSC_RESERVE,
      [key(sonicUsdt)]: SONIC_USDT_RESERVE,
    };
    const expectUsdtVault = (vault: Address) => {
      if (vault.toLowerCase() !== sodaUsdt.vault.toLowerCase()) throw new Error(`read from unexpected vault ${vault}`);
    };
    vi.spyOn(EvmVaultTokenService, 'getTokenInfos').mockImplementation(async (vault, tokens) => {
      expectUsdtVault(vault);
      return tokens.map(t => {
        const found = infos[t.toLowerCase()];
        if (!found) throw new Error(`no token info stub for ${t}`);
        return found;
      });
    });
    vi.spyOn(EvmVaultTokenService, 'getVaultReserves').mockImplementation(async vault => {
      expectUsdtVault(vault);
      return { tokens: Object.keys(balances) as Address[], balances: Object.values(balances) };
    });
  });

  it('caps a bridge into plain USDT on Sonic at the vault’s Sonic USDT reserve', async () => {
    expect(await sodax.bridge.getBridgeableAmount(arbUsdt, sonicUsdt)).toEqual(
      limit(SONIC_USDT_RESERVE, 6, 'WITHDRAWAL_LIMIT'),
    );
  });

  it('returns the deposit room into plain USDT on Sonic when the reserve is larger', async () => {
    balances[key(sonicUsdt)] = 200_000_000_000n;
    expect(await sodax.bridge.getBridgeableAmount(arbUsdt, sonicUsdt)).toEqual(limit(ARB_ROOM, 6, 'DEPOSIT_LIMIT'));
  });

  it('only checks the deposit room for a bridge into the vault token on Sonic', async () => {
    expect(await sodax.bridge.getBridgeableAmount(arbUsdt, sodaUsdt)).toEqual(limit(ARB_ROOM, 6, 'DEPOSIT_LIMIT'));
  });

  it('caps a bridge out of plain USDT on Sonic at its deposit room when that is lower', async () => {
    infos[key(sonicUsdt)] = info(6, 1_000_000_000n);
    expect(await sodax.bridge.getBridgeableAmount(sonicUsdt, arbUsdt)).toEqual(
      limit(1_000_000_000n - SONIC_USDT_RESERVE, 6, 'DEPOSIT_LIMIT'),
    );
  });

  it('caps a bridge out of plain USDT on Sonic at the destination reserve when that is lower', async () => {
    expect(await sodax.bridge.getBridgeableAmount(sonicUsdt, arbUsdt)).toEqual(
      limit(ARB_RESERVE, 6, 'WITHDRAWAL_LIMIT'),
    );
  });

  it('returns 0 for a bridge out of plain USDT on Sonic when the vault does not accept it', async () => {
    infos[key(sonicUsdt)] = info(6, 500_000_000_000n, false);
    expect(await sodax.bridge.getBridgeableAmount(sonicUsdt, arbUsdt)).toEqual(limit(0n, 6, 'DEPOSIT_LIMIT'));
  });

  it('returns 0 for a spoke source the vault does not accept', async () => {
    infos[key(arbUsdt)] = info(6, ARB_CAP, false);
    expect(await sodax.bridge.getBridgeableAmount(arbUsdt, sonicUsdt)).toEqual(limit(0n, 6, 'DEPOSIT_LIMIT'));
  });

  it('only checks the destination reserve for a bridge out of the vault token on Sonic', async () => {
    expect(await sodax.bridge.getBridgeableAmount(sodaUsdt, arbUsdt)).toEqual(
      limit(ARB_RESERVE, 6, 'WITHDRAWAL_LIMIT'),
    );
  });

  it('compares spoke-to-spoke limits across decimals and returns the lower one', async () => {
    expect(await sodax.bridge.getBridgeableAmount(arbUsdt, bscUsdt)).toEqual(
      limit(BSC_RESERVE, 18, 'WITHDRAWAL_LIMIT'),
    );
    balances[key(bscUsdt)] = 200_000n * 10n ** 18n;
    expect(await sodax.bridge.getBridgeableAmount(arbUsdt, bscUsdt)).toEqual(limit(ARB_ROOM, 6, 'DEPOSIT_LIMIT'));
  });

  it('floors the deposit room at 0 when the reserve is already over the cap', async () => {
    infos[key(arbUsdt)] = info(6, ARB_RESERVE - 1n);
    expect(await sodax.bridge.getBridgeableAmount(arbUsdt, sodaUsdt)).toEqual(limit(0n, 6, 'DEPOSIT_LIMIT'));
    infos[key(sonicUsdt)] = info(6, SONIC_USDT_RESERVE - 1n);
    expect(await sodax.bridge.getBridgeableAmount(sonicUsdt, arbUsdt)).toEqual(limit(0n, 6, 'DEPOSIT_LIMIT'));
  });

  it('only checks the deposit room when both ends share a hub asset', async () => {
    expect(await sodax.bridge.getBridgeableAmount(sonicUsdt, sonicUsdt)).toEqual(
      limit(500_000_000_000n - SONIC_USDT_RESERVE, 6, 'DEPOSIT_LIMIT'),
    );
    expect(await sodax.bridge.getBridgeableAmount(arbUsdt, arbUsdt)).toEqual(limit(ARB_ROOM, 6, 'DEPOSIT_LIMIT'));
  });

  it('rejects a vault token sent as itself without reading the vault', async () => {
    const result = await sodax.bridge.getBridgeableAmount(sodaUsdt, sodaUsdt);
    expect(!result.ok && result.error.code).toBe('VALIDATION_FAILED');
    expect(!result.ok && result.error.message).toContain('No vault step runs');
    expect(!result.ok && result.error.context?.field).toBe('route');
    expect(EvmVaultTokenService.getVaultReserves).not.toHaveBeenCalled();
  });

  it('reports no vault limit for Solana BONK bridged to its Sonic hub asset', async () => {
    const bonk = realToken(SOLANA, 'BONK');
    const sonicBonk = { ...bonk, chainKey: ChainKeys.SONIC_MAINNET, address: bonk.hubAsset };

    expect(sodax.bridge.isBridgeable({ from: bonk, to: sonicBonk })).toBe(true);
    expect(await sodax.bridge.getBridgeableAmount(bonk, sonicBonk)).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', context: { field: 'route' } },
    });
    expect(EvmVaultTokenService.getVaultReserves).not.toHaveBeenCalled();
  });

  it('resolves a hub asset held on Sonic the way bridge() does', async () => {
    const btc = realToken(BTC, 'BTC');
    const sonicBtc = { ...btc, chainKey: ChainKeys.SONIC_MAINNET, address: btc.hubAsset };
    const BTC_CAP = 1_000_000_000n;
    const BTC_RESERVE = 250_000_000n;
    vi.spyOn(EvmVaultTokenService, 'getTokenInfos').mockResolvedValue([info(8, BTC_CAP), info(8, BTC_CAP)]);
    const reservesSpy = vi
      .spyOn(EvmVaultTokenService, 'getVaultReserves')
      .mockResolvedValue({ tokens: [btc.hubAsset], balances: [BTC_RESERVE] });

    expect(sodax.bridge.isBridgeable({ from: sonicBtc, to: btc })).toBe(true);
    expect(await sodax.bridge.getBridgeableAmount(sonicBtc, btc)).toEqual(
      limit(BTC_CAP - BTC_RESERVE, 8, 'DEPOSIT_LIMIT'),
    );
    expect(reservesSpy.mock.calls[0]?.[0]).toBe(btc.vault);
  });
});
