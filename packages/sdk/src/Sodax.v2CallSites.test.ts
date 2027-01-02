// Call sites as v2 code writes them: the chain a call acts on is any chain key. They are the calls the hooks of
// `@sodax/dapp-kit` and the node scripts make. `pnpm checkTs` is the check: nothing here is called.
import type { ChainKeys, GetWalletProviderType, SpokeChainKey } from '@sodax/types';
import { expect, it } from 'vitest';
import { Sodax } from './Sodax.js';
import { chains, features } from './all.js';
import type { BridgeParams } from './features/bridge/BridgeService.js';
import type { AssetDepositAction, AssetWithdrawAction } from './features/dex/AssetService.js';
import type { ClSupplyAction } from './features/dex/ConcentratedLiquidityService.js';
import type {
  LeverageYieldSwapDepositParams,
  LeverageYieldSwapWithdrawParams,
  VaultSwapActionParams,
} from './features/leverageYield/LeverageYieldService.js';
import type { UnifiedBnUSDMigrateAction } from './features/migration/BnUSDMigrationService.js';
import type {
  MoneyMarketApproveActionParams,
  MoneyMarketBorrowActionParams,
  MoneyMarketParams,
  MoneyMarketSupplyActionParams,
} from './features/moneyMarket/MoneyMarketService.js';
import {
  PartnerFeeClaimService,
  type PartnerFeeClaimServiceConstructorParams,
} from './features/partners/PartnerFeeClaimService.js';
import { PartnerService, type PartnerServiceConstructorParams } from './features/partners/PartnerService.js';
import type { WithdrawHubAssetAction } from './features/recovery/RecoveryService.js';
import { SponsoringService } from './features/sponsoring/SponsoringService.js';
import { type StakeAction, StakingService } from './features/staking/StakingService.js';
import type { CancelIntentParams, LimitOrderActionParams, SwapActionParams } from './features/swaps/SwapService.js';
import { SpokeService } from './shared/services/spoke/SpokeService.js';
import type { GetBalancesParams } from './shared/types/spoke-types.js';
import type { Same } from './test-utils/typeTests.js';

const fromAll = new Sodax({ chains, features });

/** What a v2 hook or script holds for a call, for any chain key `K`. */
type V2Vars<K extends SpokeChainKey> = {
  swap: SwapActionParams<K, false>;
  limitOrder: LimitOrderActionParams<K, false>;
  cancel: { params: CancelIntentParams<K>; walletProvider: SwapActionParams<K, false>['walletProvider'] };
  supply: MoneyMarketSupplyActionParams<K, false>;
  borrow: MoneyMarketBorrowActionParams<K, false>;
  approve: MoneyMarketApproveActionParams<K, false>;
  allowance: MoneyMarketParams<K>;
  bridge: BridgeParams<K, false>;
  stake: StakeAction<K, false>;
  migrate: UnifiedBnUSDMigrateAction<K, false>;
  deposit: AssetDepositAction<K, false>;
  withdraw: AssetWithdrawAction<K, false>;
  supplyLiquidity: ClSupplyAction<K, false>;
  vaultSwap: VaultSwapActionParams<K, false>;
  recover: WithdrawHubAssetAction<K, false>;
  balances: GetBalancesParams<K>;
};

const v2CallSites = <K extends SpokeChainKey>(sodax: Sodax, vars: V2Vars<K>, chainKey: SpokeChainKey) => [
  sodax.swaps.swap(vars.swap),
  sodax.swaps.swapWithApproval(vars.swap),
  sodax.swaps.isAllowanceValid(vars.swap),
  sodax.swaps.approve(vars.swap),
  sodax.swaps.createIntent(vars.swap),
  sodax.swaps.createLimitOrder(vars.limitOrder),
  sodax.swaps.cancelIntent(vars.cancel),
  sodax.moneyMarket.supply(vars.supply),
  sodax.moneyMarket.borrow(vars.borrow),
  sodax.moneyMarket.approve(vars.approve),
  sodax.moneyMarket.isAllowanceValid({ params: vars.allowance }),
  sodax.bridge.bridge(vars.bridge),
  sodax.bridge.isAllowanceValid(vars.bridge),
  sodax.staking.stake(vars.stake),
  sodax.staking.approve(vars.stake),
  sodax.migration.migratebnUSD(vars.migrate),
  sodax.dex.assetService.deposit(vars.deposit),
  sodax.dex.assetService.withdraw(vars.withdraw),
  sodax.dex.clService.supplyLiquidity(vars.supplyLiquidity),
  sodax.leverageYield.vaultSwap(vars.vaultSwap),
  sodax.recovery.withdrawHubAsset<K, false>(vars.recover),
  sodax.spoke.getWalletBalances(vars.balances),
  sodax.spoke.getLimit('0x0000000000000000000000000000000000000000', chainKey),
  sodax.spoke.verifyTxHash({ txHash: '0x', chainKey }),
  sodax.spoke.getSpokeService(chainKey),
];

it('types an instance made from `@sodax/sdk/all` as `Sodax` written with no arguments', () => {
  const oneType: Same<typeof fromAll, Sodax> = true;
  expect(oneType).toBe(true);
});

it('compiles the v2 call sites against that type, and takes the instance made from `@sodax/sdk/all`', () => {
  const onTheInstance = <K extends SpokeChainKey>(vars: V2Vars<K>, chainKey: SpokeChainKey) =>
    v2CallSites(fromAll, vars, chainKey);
  expect(onTheInstance).toBeTypeOf('function');
});

it('keeps a spoke of v2 code a spoke for every chain, however the code names its type', () => {
  const v2Spokes = (chainKey: SpokeChainKey, unseen: unknown) => {
    const parts: PartnerServiceConstructorParams = fromAll;
    const feeClaimParts: PartnerFeeClaimServiceConstructorParams = fromAll;
    const derivedParts: ConstructorParameters<typeof PartnerService>[0] = fromAll;
    const byHand: InstanceType<typeof SpokeService> = new SpokeService(fromAll);
    const sponsoringParts: ConstructorParameters<typeof SponsoringService>[0] = { ...fromAll, api: fromAll.backendApi };
    const everyStaking: StakingService = new StakingService({ ...fromAll, spoke: feeClaimParts.spoke });
    return [
      new PartnerService(parts),
      new PartnerFeeClaimService(feeClaimParts),
      parts.spoke.getSpokeService(chainKey),
      derivedParts.spoke.getSpokeService(chainKey),
      byHand.getSpokeService(chainKey),
      new SponsoringService(sponsoringParts),
      sponsoringParts.spoke.getSpokeService(chainKey),
      unseen instanceof SpokeService && unseen.getSpokeService(chainKey),
      everyStaking,
    ];
  };
  expect(v2Spokes).toBeTypeOf('function');
});

it('gives an instance that lists everything the members it had in v2, and no other', () => {
  type V2Members =
    | 'instanceConfig'
    | 'swaps'
    | 'moneyMarket'
    | 'migration'
    | 'backendApi'
    | 'api'
    | 'bridge'
    | 'staking'
    | 'partners'
    | 'recovery'
    | 'dex'
    | 'sponsoring'
    | 'leverageYield'
    | 'config'
    | 'hubProvider'
    | 'spoke'
    | 'initialize';
  const members: [Same<keyof Sodax, V2Members>, Same<keyof typeof fromAll, V2Members>] = [true, true];
  expect(members).toEqual([true, true]);
});

type Base = typeof ChainKeys.BASE_MAINNET;

it('signs a leverage yield payload with the wallet provider of the chain it was built for', () => {
  const buildThenSwap = async (
    sodax: Sodax,
    onAnyChain: { deposit: LeverageYieldSwapDepositParams; withdraw: LeverageYieldSwapWithdrawParams },
    onBase: { deposit: LeverageYieldSwapDepositParams<Base>; withdraw: LeverageYieldSwapWithdrawParams<Base> },
    providers: { ofAnyChain: GetWalletProviderType<SpokeChainKey>; ofBase: GetWalletProviderType<Base> },
  ) => {
    const anyChain = await sodax.leverageYield.deposit(onAnyChain.deposit);
    const base = await sodax.leverageYield.deposit(onBase.deposit);
    const out = await sodax.leverageYield.withdraw(onBase.withdraw);
    if (!anyChain.ok || !base.ok || !out.ok) return [];
    return [
      sodax.leverageYield.vaultSwap({ ...anyChain.value, walletProvider: providers.ofAnyChain }),
      sodax.leverageYield.vaultSwap({ ...base.value, walletProvider: providers.ofBase }),
      sodax.leverageYield.vaultSwap({ ...out.value, walletProvider: providers.ofBase }),
      // @ts-expect-error v2 took any wallet provider here: a payload built for Base needs an EVM one
      sodax.leverageYield.vaultSwap({ ...base.value, walletProvider: providers.ofAnyChain }),
      // @ts-expect-error and so does every other call that takes the payload, such as the approval check of swaps
      sodax.swaps.isAllowanceValid({ params: base.value.params, walletProvider: providers.ofAnyChain }),
    ];
  };
  expect(buildThenSwap).toBeTypeOf('function');
});
