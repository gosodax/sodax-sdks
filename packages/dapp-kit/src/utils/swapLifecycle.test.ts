import {
  ATOMIC_BATCH_UNCONFIRMED,
  ChainKeys,
  HookKind,
  IndeterminateOutcomeError,
  SodaxError,
  type CreateIntentParams,
  type SwapWithApprovalResponse,
} from '@sodax/sdk';
import { describe, expect, it } from 'vitest';
import type { NearStorageGateState } from './nearStorageGate.js';
import type { StellarGateState } from './stellarGate.js';
import type { HederaGateState } from './hederaGate.js';
import type { XrpGateState } from './xrpGate.js';
import {
  isSameIntent,
  resolveSwapLifecycle,
  toSwapAttempt,
  type SwapAttemptSource,
  type SwapLifecycleInputs,
} from './swapLifecycle.js';

const PARAMS: CreateIntentParams = {
  inputToken: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
  outputToken: '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f',
  inputAmount: 1_000_000n,
  minOutputAmount: 900_000n,
  deadline: 100n,
  allowPartialFill: false,
  srcChainKey: ChainKeys.BSC_MAINNET,
  dstChainKey: ChainKeys.ARBITRUM_MAINNET,
  srcAddress: '0x1111111111111111111111111111111111111111',
  dstAddress: '0x2222222222222222222222222222222222222222',
  solver: '0x0000000000000000000000000000000000000000',
  data: '0x',
};

const RESPONSE = {
  intentDeliveryInfo: { srcChainKey: ChainKeys.BSC_MAINNET, srcTxHash: '0xsrc', dstTxHash: '0xhub' },
  approvalStrategy: 'atomic-batch',
} as unknown as SwapWithApprovalResponse; // Only intentDeliveryInfo is read; the rest is irrelevant here.

const mutation = (overrides: Partial<SwapAttemptSource> = {}): SwapAttemptSource => ({
  status: 'idle',
  data: undefined,
  error: null,
  variables: undefined,
  ...overrides,
});

const OPEN_STELLAR: StellarGateState = {
  isStellar: false,
  needsActivation: false,
  needsFunding: false,
  needsTrustline: false,
  needsIssuerAuthorization: false,
  checkFailed: false,
  blocksAction: false,
};
const OPEN_NEAR: NearStorageGateState = { isNear: false, needsRegistration: false, blocksAction: false };
const OPEN_XRP: XrpGateState = {
  isXrpIssuedToken: false,
  needsTrustline: false,
  needsFunding: false,
  blockedReason: undefined,
  checkFailed: false,
  blocksAction: false,
};
const OPEN_HEDERA: HederaGateState = {
  isHederaHtsToken: false,
  needsAssociation: false,
  blockedReason: undefined,
  checkFailed: false,
  blocksAction: false,
};

const inputs = (overrides: Partial<SwapLifecycleInputs> = {}): SwapLifecycleInputs => ({
  attempt: { phase: 'none' },
  status: undefined,
  statusError: undefined,
  hasInputs: true,
  stellar: OPEN_STELLAR,
  nearStorage: OPEN_NEAR,
  xrp: OPEN_XRP,
  hedera: OPEN_HEDERA,
  externalBlocked: false,
  setupBusy: false,
  isWrongChain: false,
  hederaWrongChain: false,
  strategy: { data: 'atomic-batch', error: null },
  ...overrides,
});

describe('isSameIntent', () => {
  it('treats a rebuilt deadline as the same swap', () => {
    expect(isSameIntent(PARAMS, { ...PARAMS, deadline: 999n })).toBe(true);
  });

  it('treats a different amount or recipient as a different swap', () => {
    expect(isSameIntent(PARAMS, { ...PARAMS, inputAmount: 2n })).toBe(false);
    expect(isSameIntent(PARAMS, { ...PARAMS, dstAddress: '0x3333333333333333333333333333333333333333' })).toBe(false);
  });

  it('treats setting or changing the refund address as a different swap', () => {
    const refundAddress = '0x4444444444444444444444444444444444444444';
    expect(isSameIntent(PARAMS, { ...PARAMS, refundAddress })).toBe(false);
    expect(isSameIntent({ ...PARAMS, refundAddress }, { ...PARAMS, refundAddress })).toBe(true);
    expect(
      isSameIntent(
        { ...PARAMS, refundAddress },
        { ...PARAMS, refundAddress: '0x5555555555555555555555555555555555555555' },
      ),
    ).toBe(false);
  });

  it('treats turning a delivery hook on, or changing data or fill mode, as a different swap', () => {
    expect(isSameIntent(PARAMS, { ...PARAMS, hook: { kind: HookKind.FLINT_DEPOSIT } })).toBe(false);
    expect(isSameIntent(PARAMS, { ...PARAMS, data: '0x01' })).toBe(false);
    expect(isSameIntent(PARAMS, { ...PARAMS, allowPartialFill: true })).toBe(false);
    expect(isSameIntent(PARAMS, { ...PARAMS, deliveryData: '0x02' })).toBe(false);
  });
});

describe('toSwapAttempt', () => {
  it('has no attempt before the first swap', () => {
    expect(toSwapAttempt(mutation(), PARAMS)).toEqual({ phase: 'none' });
  });

  it('reports any in-flight swap, even after the params changed', () => {
    const pending = mutation({ status: 'pending', variables: { params: PARAMS } });
    expect(toSwapAttempt(pending, { ...PARAMS, inputAmount: 5n })).toEqual({ phase: 'submitting' });
  });

  it('tracks a successful swap by its source tx while the params are unchanged', () => {
    const done = mutation({ status: 'success', data: RESPONSE, variables: { params: PARAMS } });
    expect(toSwapAttempt(done, PARAMS)).toEqual({
      phase: 'broadcast',
      srcChainKey: ChainKeys.BSC_MAINNET,
      srcTxHash: '0xsrc',
      dstTxHash: '0xhub',
    });
  });

  it('forgets a finished swap once the params change', () => {
    const done = mutation({ status: 'success', data: RESPONSE, variables: { params: PARAMS } });
    expect(toSwapAttempt(done, { ...PARAMS, inputAmount: 5n })).toEqual({ phase: 'none' });
    expect(toSwapAttempt(done, undefined)).toEqual({ phase: 'none' });
  });

  // A refreshed quote rebuilds the params with a new minimum output.
  const REQUOTED: CreateIntentParams = { ...PARAMS, minOutputAmount: 899_000n };

  it('keeps tracking a swap that failed after broadcast, even after the params changed', () => {
    const error = new SodaxError('RELAY_TIMEOUT', 'relay timed out', {
      feature: 'swap',
      context: { srcChainKey: ChainKeys.BSC_MAINNET, srcTxHash: '0xsrc' },
    });
    const failed = mutation({ status: 'error', error, variables: { params: PARAMS } });
    const tracked = { phase: 'broadcast', srcChainKey: ChainKeys.BSC_MAINNET, srcTxHash: '0xsrc', error };
    expect(toSwapAttempt(failed, PARAMS)).toEqual(tracked);
    expect(toSwapAttempt(failed, REQUOTED)).toEqual(tracked);
    expect(toSwapAttempt(failed, undefined)).toEqual(tracked);
  });

  it('holds a batch the wallet accepted but never confirmed as unconfirmed, never as a retryable failure', () => {
    const error = new SodaxError('TX_VERIFICATION_FAILED', 'batch not confirmed', {
      feature: 'swap',
      context: { reason: ATOMIC_BATCH_UNCONFIRMED, batchId: 'batch-1' },
    });
    const failed = mutation({ status: 'error', error, variables: { params: PARAMS } });
    expect(toSwapAttempt(failed, PARAMS)).toEqual({ phase: 'unconfirmed', batchId: 'batch-1', error });
    // It may still land, so new params must not re-enable the swap.
    expect(toSwapAttempt(failed, REQUOTED)).toEqual({ phase: 'unconfirmed', batchId: 'batch-1', error });
  });

  it('keeps the call count of an unconfirmed batch, so resuming can match one receipt per call', () => {
    const error = new SodaxError('TX_VERIFICATION_FAILED', 'batch not confirmed', {
      feature: 'swap',
      context: { reason: ATOMIC_BATCH_UNCONFIRMED, batchId: 'batch-1', callCount: 2 },
    });
    const failed = mutation({ status: 'error', error, variables: { params: PARAMS } });
    expect(toSwapAttempt(failed, PARAMS)).toEqual({ phase: 'unconfirmed', batchId: 'batch-1', callCount: 2, error });
  });

  it('holds a send whose outcome is unknown, with no hash or recovery, even after the params changed', () => {
    const error = new SodaxError('INTENT_CREATION_FAILED', 'deposit failed', {
      feature: 'swap',
      cause: new Error('send failed', {
        cause: new IndeterminateOutcomeError('The sponsored send may have landed.', { cause: new Error('timeout') }),
      }),
    });
    const failed = mutation({ status: 'error', error, variables: { params: PARAMS } });
    const unknown = { phase: 'unknown', srcChainKey: ChainKeys.BSC_MAINNET, error };
    expect(toSwapAttempt(failed, PARAMS)).toEqual(unknown);
    // It may still land, so new params must not re-enable the swap.
    expect(toSwapAttempt(failed, REQUOTED)).toEqual(unknown);
    expect(toSwapAttempt(failed, undefined)).toEqual(unknown);
  });

  it('reports a failure before broadcast as failed', () => {
    const error = new SodaxError('USER_REJECTED', 'User rejected the request', { feature: 'swap' });
    const failed = mutation({ status: 'error', error, variables: { params: PARAMS } });
    expect(toSwapAttempt(failed, PARAMS)).toEqual({ phase: 'failed', error });
    expect(toSwapAttempt(failed, REQUOTED)).toEqual({ phase: 'none' });
  });
});

describe('resolveSwapLifecycle', () => {
  const broadcast = { phase: 'broadcast', srcChainKey: ChainKeys.BSC_MAINNET, srcTxHash: '0xsrc' } as const;

  it('is ready with the approval strategy once nothing blocks', () => {
    expect(resolveSwapLifecycle(inputs())).toEqual({ kind: 'ready', approvalStrategy: 'atomic-batch' });
  });

  it('shows an unknown outcome as pending with no hash, before anything else', () => {
    const error = new Error('unknown outcome');
    const attempt = { phase: 'unknown', srcChainKey: ChainKeys.BSC_MAINNET, error } as const;
    expect(resolveSwapLifecycle(inputs({ attempt, hasInputs: false }))).toEqual({
      kind: 'pending',
      srcChainKey: ChainKeys.BSC_MAINNET,
      error,
    });
  });

  it('is idle without intent params or a wallet', () => {
    expect(resolveSwapLifecycle(inputs({ hasInputs: false }))).toEqual({ kind: 'idle' });
  });

  it('is submitting while the swap is in flight, whatever else holds', () => {
    expect(resolveSwapLifecycle(inputs({ attempt: { phase: 'submitting' }, isWrongChain: true }))).toEqual({
      kind: 'submitting',
    });
  });

  it('follows a broadcast swap through pending, settled and failed', () => {
    expect(resolveSwapLifecycle(inputs({ attempt: broadcast }))).toEqual({ kind: 'pending', ...stripPhase(broadcast) });
    expect(
      resolveSwapLifecycle(inputs({ attempt: broadcast, status: { state: 'solved', fillTxHash: '0xfill' } })),
    ).toEqual({ kind: 'settled', ...stripPhase(broadcast), fillTxHash: '0xfill' });
    const failed = resolveSwapLifecycle(inputs({ attempt: broadcast, status: { state: 'failed' } }));
    expect(failed).toMatchObject({ kind: 'failed', ...stripPhase(broadcast) });
  });

  it('keeps a post-broadcast failure pending, with its error, until the status says otherwise', () => {
    const error = new Error('relay timed out');
    expect(resolveSwapLifecycle(inputs({ attempt: { ...broadcast, error } }))).toEqual({
      kind: 'pending',
      ...stripPhase(broadcast),
      error,
    });
    expect(resolveSwapLifecycle(inputs({ attempt: { ...broadcast, error }, status: { state: 'failed' } }))).toEqual({
      kind: 'failed',
      error,
      ...stripPhase(broadcast),
    });
  });

  it('surfaces a status read that cannot recover on the pending state', () => {
    const statusError = new Error('API key rejected');
    expect(resolveSwapLifecycle(inputs({ attempt: broadcast, statusError }))).toEqual({
      kind: 'pending',
      ...stripPhase(broadcast),
      error: statusError,
    });
  });

  it('reports an unconfirmed batch as unconfirmed, whatever else holds', () => {
    const error = new Error('batch not confirmed');
    expect(
      resolveSwapLifecycle(
        inputs({ attempt: { phase: 'unconfirmed', batchId: 'batch-1', callCount: 2, error }, isWrongChain: true }),
      ),
    ).toEqual({ kind: 'unconfirmed', batchId: 'batch-1', callCount: 2, error });
  });

  it('reports a failure before broadcast', () => {
    const error = new Error('User rejected the request');
    expect(resolveSwapLifecycle(inputs({ attempt: { phase: 'failed', error } }))).toEqual({ kind: 'failed', error });
  });

  it.each([
    [true, false, undefined, { kind: 'needsChainSwitch' }],
    [false, false, undefined, { kind: 'needsSetup', reason: 'hederaAssociation' }],
    [true, true, undefined, { kind: 'checking' }],
    [true, false, 'frozen', { kind: 'needsSetup', reason: 'hederaBlocked' }],
  ] as const)('resolves Hedera setup with wrongChain=%s busy=%s blocked=%s', (hederaWrongChain, setupBusy, blockedReason, expected) => {
    expect(
      resolveSwapLifecycle(
        inputs({
          hederaWrongChain,
          setupBusy,
          hedera: { ...OPEN_HEDERA, isHederaHtsToken: true, needsAssociation: true, blocksAction: true, blockedReason },
        }),
      ),
    ).toEqual(expected);
  });

  it.each([
    [{ needsActivation: true, blocksAction: true }, 'stellarActivation'],
    [{ needsFunding: true, blocksAction: true }, 'stellarFunding'],
    [{ needsTrustline: true, blocksAction: true }, 'stellarTrustline'],
    [{ needsIssuerAuthorization: true, blocksAction: true }, 'stellarBlocked'],
    [{ checkFailed: true, blocksAction: true }, 'stellarCheckFailed'],
  ] as const)('blocks on the Stellar gate (%o → %s)', (gate, reason) => {
    expect(resolveSwapLifecycle(inputs({ stellar: { ...OPEN_STELLAR, isStellar: true, ...gate } }))).toEqual({
      kind: 'needsSetup',
      reason,
    });
  });

  it.each([
    [{ needsTrustline: true, blocksAction: true }, 'xrpTrustline'],
    [{ needsFunding: true, blocksAction: true }, 'xrpFunding'],
    [{ blockedReason: 'issuer_frozen', blocksAction: true }, 'xrpBlocked'],
    [{ checkFailed: true, blocksAction: true }, 'xrpCheckFailed'],
  ] as const)('blocks on the XRPL gate (%o → %s)', (gate, reason) => {
    expect(resolveSwapLifecycle(inputs({ xrp: { ...OPEN_XRP, isXrpIssuedToken: true, ...gate } }))).toEqual({
      kind: 'needsSetup',
      reason,
    });
  });

  it('is checking while the XRPL gate resolves, or while a TrustSet and its refreshed check run', () => {
    const xrp = { ...OPEN_XRP, isXrpIssuedToken: true, blocksAction: true };
    expect(resolveSwapLifecycle(inputs({ xrp }))).toEqual({ kind: 'checking' });
    expect(resolveSwapLifecycle(inputs({ xrp: { ...xrp, needsTrustline: true }, setupBusy: true }))).toEqual({
      kind: 'checking',
    });
    // Once the trustline is in place the swap goes ahead.
    expect(resolveSwapLifecycle(inputs({ xrp: { ...OPEN_XRP, isXrpIssuedToken: true } }))).toEqual({
      kind: 'ready',
      approvalStrategy: 'atomic-batch',
    });
  });

  it.each([
    [{ needsAssociation: true, blocksAction: true }, 'hederaAssociation'],
    [{ blockedReason: 'account_missing', blocksAction: true }, 'hederaBlocked'],
    [{ blockedReason: 'frozen', blocksAction: true }, 'hederaBlocked'],
    [{ blockedReason: 'kyc_not_granted', blocksAction: true }, 'hederaBlocked'],
    [{ checkFailed: true, blocksAction: true }, 'hederaCheckFailed'],
  ] as const)('blocks on the Hedera gate (%o → %s)', (gate, reason) => {
    expect(resolveSwapLifecycle(inputs({ hedera: { ...OPEN_HEDERA, isHederaHtsToken: true, ...gate } }))).toEqual({
      kind: 'needsSetup',
      reason,
    });
  });

  it('is checking while the Hedera gate resolves, or while an association and its refreshed check run', () => {
    const hedera = { ...OPEN_HEDERA, isHederaHtsToken: true, blocksAction: true };
    expect(resolveSwapLifecycle(inputs({ hedera }))).toEqual({ kind: 'checking' });
    expect(resolveSwapLifecycle(inputs({ hedera: { ...hedera, needsAssociation: true }, setupBusy: true }))).toEqual({
      kind: 'checking',
    });
    // Once the token is associated the swap goes ahead.
    expect(resolveSwapLifecycle(inputs({ hedera: { ...OPEN_HEDERA, isHederaHtsToken: true } }))).toEqual({
      kind: 'ready',
      approvalStrategy: 'atomic-batch',
    });
  });

  it('reports a Hedera refusal no association fixes before the association step', () => {
    const hedera = { ...OPEN_HEDERA, isHederaHtsToken: true, blocksAction: true, blockedReason: 'frozen' as const };
    expect(resolveSwapLifecycle(inputs({ hedera: { ...hedera, needsAssociation: true } }))).toEqual({
      kind: 'needsSetup',
      reason: 'hederaBlocked',
    });
  });

  it('blocks on NEAR storage, then on the app-owned prerequisite', () => {
    expect(
      resolveSwapLifecycle(inputs({ nearStorage: { isNear: true, needsRegistration: true, blocksAction: true } })),
    ).toEqual({ kind: 'needsSetup', reason: 'nearStorage' });
    // An errored check leaves `blocksAction` false; the lifecycle must not read that as "registered".
    expect(
      resolveSwapLifecycle(
        inputs({ nearStorage: { isNear: true, needsRegistration: false, blocksAction: false, checkFailed: true } }),
      ),
    ).toEqual({ kind: 'needsSetup', reason: 'nearStorageCheckFailed' });
    expect(resolveSwapLifecycle(inputs({ externalBlocked: true }))).toEqual({ kind: 'needsSetup', reason: 'external' });
  });

  it('is checking, not needsSetup, while a setup tx or its refreshed check is still running', () => {
    const trustline = { stellar: { ...OPEN_STELLAR, isStellar: true, needsTrustline: true, blocksAction: true } };
    expect(resolveSwapLifecycle(inputs({ ...trustline, setupBusy: true }))).toEqual({ kind: 'checking' });
    expect(resolveSwapLifecycle(inputs({ externalBlocked: true, setupBusy: true }))).toEqual({ kind: 'checking' });
    // Nothing to set up: a busy flag alone does not hold a ready swap.
    expect(resolveSwapLifecycle(inputs({ setupBusy: true }))).toEqual({
      kind: 'ready',
      approvalStrategy: 'atomic-batch',
    });
  });

  it('is checking while a gate is still resolving', () => {
    expect(resolveSwapLifecycle(inputs({ stellar: { ...OPEN_STELLAR, isStellar: true, blocksAction: true } }))).toEqual(
      {
        kind: 'checking',
      },
    );
    expect(
      resolveSwapLifecycle(inputs({ nearStorage: { isNear: true, needsRegistration: false, blocksAction: true } })),
    ).toEqual({
      kind: 'checking',
    });
  });

  it('asks for a chain switch only once the destination is clear', () => {
    expect(resolveSwapLifecycle(inputs({ isWrongChain: true }))).toEqual({ kind: 'needsChainSwitch' });
    expect(resolveSwapLifecycle(inputs({ isWrongChain: true, externalBlocked: true }))).toEqual({
      kind: 'needsSetup',
      reason: 'external',
    });
  });

  it('waits for the approval strategy, and fails when it cannot be read', () => {
    expect(resolveSwapLifecycle(inputs({ strategy: { data: undefined, error: null } }))).toEqual({ kind: 'checking' });
    const error = new Error('allowance read failed');
    expect(resolveSwapLifecycle(inputs({ strategy: { data: undefined, error } }))).toEqual({ kind: 'failed', error });
    // A failed background refetch keeps the cached strategy, so a ready form stays ready.
    expect(resolveSwapLifecycle(inputs({ strategy: { data: 'sequential', error } }))).toEqual({
      kind: 'ready',
      approvalStrategy: 'sequential',
    });
  });
});

function stripPhase({ srcChainKey, srcTxHash }: { srcChainKey: string; srcTxHash: string }) {
  return { srcChainKey, srcTxHash };
}
