// Call sites as v2 code writes them: the chain a call acts on is any chain key. They are the calls the hooks of
// `@sodax/dapp-kit` and the node scripts make. `pnpm checkTs` is the check: nothing here is called.
import type { SpokeChainKey } from '@sodax/types';
import { expect, it } from 'vitest';
import { Sodax } from './Sodax.js';
import { chains, features } from './all.js';
import type { BridgeParams } from './features/bridge/BridgeService.js';
import type { AssetDepositAction, AssetWithdrawAction } from './features/dex/AssetService.js';
import type { ClSupplyAction } from './features/dex/ConcentratedLiquidityService.js';
import type { VaultSwapActionParams } from './features/leverageYield/LeverageYieldService.js';
import type { UnifiedBnUSDMigrateAction } from './features/migration/BnUSDMigrationService.js';
import type {
  MoneyMarketApproveActionParams,
  MoneyMarketBorrowActionParams,
  MoneyMarketParams,
  MoneyMarketSupplyActionParams,
} from './features/moneyMarket/MoneyMarketService.js';
import type { WithdrawHubAssetAction } from './features/recovery/RecoveryService.js';
import type { StakeAction } from './features/staking/StakingService.js';
import type { CancelIntentParams, LimitOrderActionParams, SwapActionParams } from './features/swaps/SwapService.js';
import type { GetBalancesParams } from './shared/types/spoke-types.js';

const fromAll = new Sodax({ chains, features });

/** True when `A` and `B` are one type, not only assignable to each other. */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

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
