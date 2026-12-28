// A feature method that would act on a chain refuses a chain whose chain type the instance was not given, as its
// first step and before any network request. A feature reaches a chain only through `this.spoke`, so the methods
// to refuse are read from the source: every public method that can reach it needs a row here.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CHAIN_KEYS, HUB_CHAIN_KEY, type SpokeChainKey, getChainType } from '@sodax/types';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { features } from '../../all.js';
import type { SodaxErrorCode } from '../../errors/codes.js';
import { isSodaxError } from '../../errors/SodaxError.js';
import { untyped } from '../../test-utils/recordChainQuestions.js';
import { untypedInstance } from '../../test-utils/instance.js';
import { howToList } from '../entities/listing.js';
import { CHAIN_NOT_LISTED } from './listed.js';

const FEATURES_DIR = fileURLToPath(new URL('../../features/', import.meta.url));

/** Members of `this.spoke` that deliver to a chain or reach only the hub, so they need no entry. */
const NEEDS_NO_ENTRY = new Set([
  'assertListed',
  'assertReleaseRecipientReady',
  'checkReleaseRecipient',
  'readReceiptGrant',
  'settleHubRelease',
  'submitHubRelease',
  'submitHubReleases',
  'waitForHubRelease',
]);

type Method = { isPublic: boolean; reaches: boolean; calls: Set<string>; chainIsListed: boolean };

/** Every method of every class in a feature folder: whether it uses `this.spoke`, and which methods it calls. */
function methodsOf(feature: string): Map<string, Map<string, Method>> {
  const classes = new Map<string, Map<string, Method>>();
  const dir = `${FEATURES_DIR}${feature}/`;
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(
    name => name.endsWith('.ts') && !name.endsWith('.test.ts'),
  );
  for (const name of files) {
    const source = ts.createSourceFile(name, readFileSync(`${dir}${name}`, 'utf8'), ts.ScriptTarget.Latest, true);
    for (const statement of source.statements) {
      if (!ts.isClassDeclaration(statement) || !statement.name) continue;
      const methods = new Map<string, Method>();
      for (const member of statement.members) {
        if (!(ts.isMethodDeclaration(member) || ts.isGetAccessorDeclaration(member)) || !member.body) continue;
        const flags = ts.getCombinedModifierFlags(member);
        const hidden = ts.ModifierFlags.Private | ts.ModifierFlags.Protected | ts.ModifierFlags.Static;
        const body = member.body.getText(source);
        const spokeMembers = [...body.matchAll(/this\.spoke\b(?:\??\.(\w+))?/g)].map(match => match[1]);
        methods.set(member.name.getText(source), {
          isPublic: (flags & hidden) === 0 && ts.isMethodDeclaration(member),
          reaches: spokeMembers.some(used => used === undefined || !NEEDS_NO_ENTRY.has(used)),
          calls: new Set([...body.matchAll(/this\.(?:\w+\.)?(\w+)\b/g)].map(match => match[1] ?? '')),
          chainIsListed: member.typeParameters?.[0]?.constraint?.getText(source) === 'Keys',
        });
      }
      classes.set(statement.name.text, methods);
    }
  }
  return classes;
}

/** `Class.method` for every method whose first type parameter, its chain, is one of the chains the instance lists. */
function methodsTypedByTheListedChains(): string[] {
  const found: string[] = [];
  for (const feature of readdirSync(FEATURES_DIR))
    for (const [className, methods] of methodsOf(feature))
      for (const [name, method] of methods)
        if (method.isPublic && method.chainIsListed) found.push(`${className}.${name}`);
  return found.sort();
}

/** `Class.method` for every public method that can reach a chain, itself or through a method of its feature. */
function methodsThatCanReachAChain(): string[] {
  const found: string[] = [];
  for (const feature of readdirSync(FEATURES_DIR)) {
    const classes = methodsOf(feature);
    const everyMethod = [...classes.values()].flatMap(methods => [...methods]);
    const reaching = new Set(everyMethod.filter(([, method]) => method.reaches).map(([name]) => name));
    for (let grew = true; grew; ) {
      grew = false;
      for (const [name, method] of everyMethod) {
        if (reaching.has(name) || ![...method.calls].some(called => reaching.has(called))) continue;
        reaching.add(name);
        grew = true;
      }
    }
    for (const [className, methods] of classes)
      for (const [name, method] of methods)
        if (method.isPublic && reaching.has(name)) found.push(`${className}.${name}`);
  }
  return found.sort();
}

// Sponsored activation cannot be built without Stellar, so it has no call to refuse.
const { sponsoring: _sponsoring, ...withoutSponsoring } = features;
const sodax = untypedInstance({ chains: {}, features: withoutSponsoring });
const { bridge, dex, leverageYield, migration, moneyMarket, recovery, staking, swaps } = sodax;

type Call = (chainKey: SpokeChainKey) => unknown;
type Row = { field: string; call: Call; wrappedIn?: SodaxErrorCode };
/** A method that acts on the chain of the parameter `field`. */
const acts = (field: string, call: Call): Row => ({ field, call });
const source = (call: Call) => acts('srcChainKey', call);
/** A method whose failures all carry one code of its own: the refusal is that failure's cause. */
const wraps = (wrappedIn: SodaxErrorCode, row: Row): Row => ({ ...row, wrappedIn });
/** The usual params of a feature method, with nothing but the chain. */
const from = (chainKey: SpokeChainKey): never => untyped({ params: { srcChainKey: chainKey } });

const HUB_ONLY = 'Acts on the hub alone, and refuses any other source as it always did.';
const STATUS =
  'Reads the status of a transaction, and fails with LOOKUP_FAILED alone. Its source is typed by `StatusSourceChainKey`: the record of an MPC-relay source is read through its chain type, where the door refuses.';
const DESTINATION = 'Its chain is a destination: delivering to a chain needs no entry.';

const ROWS: Record<string, Row | string> = {
  'AssetService.isAllowanceValid': source(k => dex.assetService.isAllowanceValid(from(k))),
  'AssetService.approve': source(k => dex.assetService.approve(from(k))),
  'AssetService.executeDeposit': source(k => dex.assetService.executeDeposit(from(k))),
  'AssetService.executeWithdraw': source(k => dex.assetService.executeWithdraw(from(k))),
  'AssetService.deposit': source(k => dex.assetService.deposit(from(k))),
  'AssetService.withdraw': source(k => dex.assetService.withdraw(from(k))),
  'BridgeService.isAllowanceValid': source(k => bridge.isAllowanceValid(from(k))),
  'BridgeService.approve': source(k => bridge.approve(from(k))),
  'BridgeService.buildApproveTxs': source(k => bridge.buildApproveTxs(from(k))),
  'BridgeService.bridge': source(k => bridge.bridge(from(k))),
  'BridgeService.getApprovalStrategy': source(k => bridge.getApprovalStrategy(from(k))),
  'BridgeService.bridgeWithApproval': source(k => bridge.bridgeWithApproval(from(k))),
  'BridgeService.createBridgeIntent': source(k => bridge.createBridgeIntent(from(k))),
  'BridgeService.getDetailedStatus': STATUS,
  'ClService.executeSupplyLiquidity': source(k => dex.clService.executeSupplyLiquidity(from(k))),
  'ClService.executeIncreaseLiquidity': source(k => dex.clService.executeIncreaseLiquidity(from(k))),
  'ClService.executeDecreaseLiquidity': source(k => dex.clService.executeDecreaseLiquidity(from(k))),
  'ClService.executeClaimRewards': source(k => dex.clService.executeClaimRewards(from(k))),
  'ClService.supplyLiquidity': source(k => dex.clService.supplyLiquidity(from(k))),
  'ClService.increaseLiquidity': source(k => dex.clService.increaseLiquidity(from(k))),
  'ClService.decreaseLiquidity': source(k => dex.clService.decreaseLiquidity(from(k))),
  'ClService.claimRewards': source(k => dex.clService.claimRewards(from(k))),
  'LeverageYieldService.createVaultIntent': source(k => leverageYield.createVaultIntent(from(k))),
  'LeverageYieldService.vaultSwap': source(k => leverageYield.vaultSwap(from(k))),
  'LeverageYieldService.getApprovalStrategy': wraps(
    'ALLOWANCE_CHECK_FAILED',
    source(k => leverageYield.getApprovalStrategy(from(k))),
  ),
  'LeverageYieldService.vaultSwapWithApproval': source(k => leverageYield.vaultSwapWithApproval(from(k))),
  'LeverageYieldService.getDetailedStatus': STATUS,
  'LeverageYieldService.approve': HUB_ONLY,
  'LeverageYieldService.isPositionFundingAllowanceValid': source(k =>
    leverageYield.isPositionFundingAllowanceValid(untyped({ srcChainKey: k })),
  ),
  'LeverageYieldService.approvePositionFunding': source(k =>
    leverageYield.approvePositionFunding(untyped({ srcChainKey: k })),
  ),
  'LeverageYieldService.openPosition': source(k => leverageYield.openPosition(from(k))),
  'LeverageYieldService.openPositionFromDebtToken': source(k => leverageYield.openPositionFromDebtToken(from(k))),
  'LeverageYieldService.openLeveragePosition': source(k => leverageYield.openLeveragePosition(from(k))),
  'LeverageYieldService.submitLeveragePositionIntent': source(k => leverageYield.submitLeveragePositionIntent(from(k))),
  'LeverageYieldService.runLeveragePositionOperation': source(k => leverageYield.runLeveragePositionOperation(from(k))),
  'LeverageYieldService.operatePosition': source(k => leverageYield.operatePosition(from(k))),
  'MigrationService.isAllowanceValid': source(k => migration.isAllowanceValid(untyped({ srcChainKey: k }), 'migrate')),
  'MigrationService.approve': source(k => migration.approve(from(k), 'migrate')),
  'MigrationService.migratebnUSD': source(k => migration.migratebnUSD(from(k))),
  'MigrationService.createMigratebnUSDIntent': source(k => migration.createMigratebnUSDIntent(from(k))),
  'MoneyMarketService.estimateGas': acts('chainKey', k => moneyMarket.estimateGas(untyped({ chainKey: k }))),
  'MoneyMarketService.isAllowanceValid': source(k => moneyMarket.isAllowanceValid(from(k))),
  'MoneyMarketService.approve': source(k => moneyMarket.approve(from(k))),
  'MoneyMarketService.supply': source(k => moneyMarket.supply(from(k))),
  'MoneyMarketService.createSupplyIntent': source(k => moneyMarket.createSupplyIntent(from(k))),
  'MoneyMarketService.borrow': source(k => moneyMarket.borrow(from(k))),
  'MoneyMarketService.createBorrowIntent': source(k => moneyMarket.createBorrowIntent(from(k))),
  'MoneyMarketService.withdraw': source(k => moneyMarket.withdraw(from(k))),
  'MoneyMarketService.createWithdrawIntent': source(k => moneyMarket.createWithdrawIntent(from(k))),
  'MoneyMarketService.repay': source(k => moneyMarket.repay(from(k))),
  'MoneyMarketService.createRepayIntent': source(k => moneyMarket.createRepayIntent(from(k))),
  'PartnerFeeClaimService.approveToken': HUB_ONLY,
  'RecoveryService.withdrawHubAsset': source(k => recovery.withdrawHubAsset(from(k))),
  'StakingService.isAllowanceValid': source(k => staking.isAllowanceValid(from(k))),
  'StakingService.approve': source(k => staking.approve(from(k))),
  'StakingService.stake': source(k => staking.stake(from(k))),
  'StakingService.createStakeIntent': source(k => staking.createStakeIntent(from(k))),
  'StakingService.unstake': source(k => staking.unstake(from(k))),
  'StakingService.createUnstakeIntent': source(k => staking.createUnstakeIntent(from(k))),
  'StakingService.instantUnstake': source(k => staking.instantUnstake(from(k))),
  'StakingService.createInstantUnstakeIntent': source(k => staking.createInstantUnstakeIntent(from(k))),
  'StakingService.claim': source(k => staking.claim(from(k))),
  'StakingService.createClaimIntent': source(k => staking.createClaimIntent(from(k))),
  'StakingService.cancelUnstake': source(k => staking.cancelUnstake(from(k))),
  'StakingService.createCancelUnstakeIntent': source(k => staking.createCancelUnstakeIntent(from(k))),
  'SwapService.estimateGas': acts('chainKey', k => swaps.estimateGas(untyped({ chainKey: k }))),
  'SwapService.getDetailedStatus': STATUS,
  'SwapService.swap': source(k => swaps.swap(from(k))),
  'SwapService.getApprovalStrategy': wraps(
    'ALLOWANCE_CHECK_FAILED',
    source(k => swaps.getApprovalStrategy(from(k))),
  ),
  'SwapService.swapWithApproval': source(k => swaps.swapWithApproval(from(k))),
  'SwapService.isAllowanceValid': source(k => swaps.isAllowanceValid(from(k))),
  'SwapService.approve': source(k => swaps.approve(from(k))),
  'SwapService.buildApproveTxs': source(k => swaps.buildApproveTxs(from(k))),
  'SwapService.createIntent': source(k => swaps.createIntent(from(k))),
  'SwapService.createLimitOrder': source(k => swaps.createLimitOrder(from(k))),
  'SwapService.createLimitOrderIntent': source(k => swaps.createLimitOrderIntent(from(k))),
  'SwapService.cancelLimitOrder': source(k => swaps.cancelLimitOrder(from(k))),
  'SwapService.createCancelIntent': source(k => swaps.createCancelIntent(from(k))),
  'SwapService.cancelIntent': source(k => swaps.cancelIntent(from(k))),
  'SwapService.waitForIntentDelivery': DESTINATION,
};

const isFailure = (result: unknown): result is { ok: false; error: unknown } =>
  typeof result === 'object' && result !== null && 'ok' in result && result.ok === false && 'error' in result;

const spokeChainKeys = CHAIN_KEYS.filter(chainKey => chainKey !== HUB_CHAIN_KEY);

describe('a feature method that would act on a chain whose chain type was not given', () => {
  const fetchSpy = vi.fn(() => Promise.reject(new Error('a network request was made')));
  beforeEach(() => vi.stubGlobal('fetch', fetchSpy));
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchSpy.mockClear();
  });

  it('has a row for every public method that can reach a chain, and no other row', () => {
    expect(Object.keys(ROWS).sort()).toEqual(methodsThatCanReachAChain());
  });

  const refusing = Object.entries(ROWS).flatMap(([name, row]) => (typeof row === 'string' ? [] : [{ name, ...row }]));
  it('types the chain of every method that refuses, and of no other, by the chains the instance lists', () => {
    expect(refusing.map(row => row.name).sort()).toEqual(methodsTypedByTheListedChains());
  });

  it.each(refusing)('$name refuses before any network request', async ({ field, call, wrappedIn }) => {
    for (const chainKey of spokeChainKeys) {
      const result = await call(chainKey);
      const failure = isFailure(result) ? result.error : undefined;
      if (wrappedIn) expect(isSodaxError(failure) && failure.code, chainKey).toBe(wrappedIn);
      const refusal = wrappedIn && isSodaxError(failure) ? failure.cause : failure;
      const chainType = getChainType(chainKey).toLowerCase();
      expect(
        isSodaxError(refusal) && [
          refusal.code,
          refusal.context?.reason,
          refusal.context?.field,
          refusal.context?.nextAction,
        ],
        chainKey,
      ).toEqual(['VALIDATION_FAILED', CHAIN_NOT_LISTED, field, howToList('chains', chainType)]);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
