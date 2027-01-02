import type {
  BridgeDefaultConfig,
  BridgeOptions,
  DeepPartial,
  DexDefaultConfig,
  LeverageYieldDefaultConfig,
  LeverageYieldOptions,
  MoneyMarketDefaultConfig,
  MoneyMarketOptions,
  SwapsDefaultConfig,
  SpokeChainKey,
  SwapsOptions,
} from '@sodax/types';
import type { BackendApiService } from '../../backendApi/BackendApiService.js';
import type { BridgeService } from '../../features/bridge/BridgeService.js';
import type { DexService } from '../../features/dex/DexService.js';
import type { LeverageYieldService } from '../../features/leverageYield/LeverageYieldService.js';
import type { MigrationService } from '../../features/migration/MigrationService.js';
import type { MoneyMarketService } from '../../features/moneyMarket/MoneyMarketService.js';
import type { PartnerService } from '../../features/partners/PartnerService.js';
import type { RecoveryService } from '../../features/recovery/RecoveryService.js';
import type { SponsoringService } from '../../features/sponsoring/SponsoringService.js';
import type { StakingService } from '../../features/staking/StakingService.js';
import type { SwapService } from '../../features/swaps/SwapService.js';
import type { ConfigService } from '../config/ConfigService.js';
import type { SpokeService } from '../services/spoke/SpokeService.js';
import { type TakesSettings, configurable } from './Configurable.js';
import type { EvmHubProvider } from './EvmHubProvider.js';

/** Each feature's service, under the name it has on `sodax`. */
export type FeatureServices<Keys extends SpokeChainKey = SpokeChainKey> = {
  readonly swaps: SwapService<Keys>;
  readonly moneyMarket: MoneyMarketService<Keys>;
  readonly dex: DexService<Keys>;
  readonly migration: MigrationService<Keys>;
  readonly bridge: BridgeService<Keys>;
  readonly staking: StakingService<Keys>;
  readonly partners: PartnerService;
  readonly recovery: RecoveryService<Keys>;
  readonly leverageYield: LeverageYieldService<Keys>;
  readonly sponsoring: SponsoringService;
};

export type FeatureName = keyof FeatureServices;

/** The core services a feature is created from. */
export type CoreServices = {
  readonly config: ConfigService;
  readonly hubProvider: EvmHubProvider;
  readonly spoke: SpokeService;
  readonly backendApi: BackendApiService;
};

/** The settings of each feature that has any: what v2 took under the feature's own key. */
export type FeatureSettings = {
  readonly swaps: DeepPartial<SwapsDefaultConfig> & SwapsOptions;
  readonly moneyMarket: DeepPartial<MoneyMarketDefaultConfig> & MoneyMarketOptions;
  readonly bridge: DeepPartial<BridgeDefaultConfig> & BridgeOptions;
  readonly leverageYield: DeepPartial<LeverageYieldDefaultConfig> & LeverageYieldOptions;
  readonly dex: DeepPartial<DexDefaultConfig>;
};

/** The chain type a feature cannot work without. Listing the feature without it is a compile error. */
export type FeatureNeeds = { readonly sponsoring: 'stellar' };

type FeatureParts<F extends FeatureName> = {
  /** Found in a bundle exactly when the feature's code is in it. */
  readonly marker: string;
  /** The chain types the feature cannot work without, as {@link FeatureNeeds} says. */
  readonly requires: F extends keyof FeatureNeeds ? readonly [FeatureNeeds[F]] : readonly [];
  readonly create: (core: CoreServices) => FeatureServices[F];
};

/** Everything `Sodax` needs from one feature. A feature that has settings takes them with `.with()`. */
export type FeatureEntry<F extends FeatureName> = FeatureParts<F> &
  (F extends keyof FeatureSettings ? TakesSettings<FeatureSettings[F], FeatureEntry<F>> : unknown);

type ConfigurableFeatureName = keyof FeatureSettings;

// Marked so a bundler drops an entry that nothing uses, when an app imports its path for a helper only.
/* @__NO_SIDE_EFFECTS__ */
export const featureEntry = <F extends ConfigurableFeatureName>(parts: FeatureParts<F>) =>
  configurable<FeatureParts<F>, FeatureSettings[F]>(parts);

/** One entry per feature, each under its own name. */
export type FeatureEntries = { readonly [F in FeatureName]: FeatureEntry<F> };
