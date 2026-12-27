import {
  HUB_CHAIN_KEY,
  sodaxConfig,
  type DeepPartial,
  type HubChainKey,
  type HubConfig,
  type Result,
  type SodaxConfig,
  type SodaxDefaultConfig,
  type SodaxOptionalConfig,
  type SonicSpokeChainConfig,
  type SpokeChainKey,
} from '@sodax/types';
import { BackendApiService } from './backendApi/BackendApiService.js';
import type { BridgeService } from './features/bridge/BridgeService.js';
import type { DexService } from './features/dex/DexService.js';
import type { LeverageYieldService } from './features/leverageYield/LeverageYieldService.js';
import type { MigrationService } from './features/migration/MigrationService.js';
import type { MoneyMarketService } from './features/moneyMarket/MoneyMarketService.js';
import type { PartnerService } from './features/partners/PartnerService.js';
import type { RecoveryService } from './features/recovery/RecoveryService.js';
import type { SponsoringService } from './features/sponsoring/SponsoringService.js';
import type { StakingService } from './features/staking/StakingService.js';
import type { SwapService } from './features/swaps/SwapService.js';
import { resolveAnalytics } from './shared/analytics.js';
import type { ChainEntries, ChainKeysOf, ChainServicesOf, ChainTypeName } from './shared/chain/ChainEntry.js';
import { ConfigService } from './shared/config/index.js';
import { type ConfigOverrides, mergeSodaxConfig } from './shared/config/mergeSodaxConfig.js';
import { EvmHubProvider } from './shared/entities/EvmHubProvider.js';
import type {
  CoreServices,
  FeatureEntries,
  FeatureEntry,
  FeatureName,
  FeatureNeeds,
  FeatureServices,
} from './shared/entities/FeatureEntry.js';
import { assertListing, howToList, withoutUnset } from './shared/entities/listing.js';
import { resolveLogger } from './shared/logger.js';
import { SpokeService } from './shared/services/spoke/SpokeService.js';
import type { HubProvider } from './shared/types/types.js';
import { merged } from './shared/utils/merged.js';
import { throwWhereNotGiven } from './shared/utils/throwWhereNotGiven.js';

/** The records the two options are checked against: one entry per chain type, and one per feature. */
export type { ChainEntries, FeatureEntries };

type Chains = Partial<ChainEntries>;
type Features = Partial<FeatureEntries>;

/** The keys a record may have: for a union of records, those of any member. */
type KeysOfAny<T> = T extends unknown ? keyof T : never;

/** The keys a record certainly has. One that is optional, or missing in a member of a union, does not count. */
type Listed<T> = { [K in KeysOfAny<T>]: [T] extends [{ readonly [P in K]: object }] ? K : never }[KeysOfAny<T>];

/** `T`, with every key that `Shape` does not have refused. */
type OnlyKeysOf<T, Shape> = T & { readonly [K in Exclude<keyof T, keyof Shape>]: never };

/** `F`, with a feature that needs a chain type accepted only beside it. Its type is otherwise what to add. */
type WithNeededChains<C, F> = {
  readonly [N in keyof F]: N extends keyof FeatureNeeds & Listed<F>
    ? FeatureNeeds[N] extends Listed<C>
      ? F[N]
      : `features.${N} needs chains.${FeatureNeeds[N]}`
    : F[N];
};

/** Everything v2 let an app set for Sonic, under `hub` and under Sonic's chain settings. A key the two share is set once. */
export type HubSettings = DeepPartial<HubConfig> & DeepPartial<SonicSpokeChainConfig>;

type OptionsOf<C, F> = {
  /** The chain types the instance acts on: where it signs, sends and reads. Each entry sits under its own name. */
  readonly chains: C;
  /** The features the instance has. Each entry sits under its own name. */
  readonly features: F;
  readonly hub?: HubSettings;
} & DeepPartial<Pick<SodaxDefaultConfig, 'api' | 'solver' | 'relay'>> &
  Pick<SodaxOptionalConfig, 'logger' | 'analytics' | 'fee' | 'apiKey'>;

/** `new Sodax(...)` options: what the instance is made of, and the settings that belong to no entry. */
export type SodaxOptions<C extends Chains = ChainEntries, F extends Features = FeatureEntries> = OptionsOf<
  OnlyKeysOf<C, ChainEntries>,
  OnlyKeysOf<F, FeatureEntries> & WithNeededChains<C, F>
>;

const FEATURE_NAMES: { readonly [F in FeatureName]: F } = {
  swaps: 'swaps',
  moneyMarket: 'moneyMarket',
  dex: 'dex',
  migration: 'migration',
  bridge: 'bridge',
  staking: 'staking',
  partners: 'partners',
  recovery: 'recovery',
  leverageYield: 'leverageYield',
  sponsoring: 'sponsoring',
};

function assertRequiredChainTypes(chains: Chains, features: Features): void {
  for (const [name, feature] of Object.entries(features)) {
    const missing = feature.requires.find(chainType => !(chainType in chains));
    if (missing) throw new Error(`features.${name} needs chains.${missing}: ${howToList('chains', missing)}`);
  }
}

function createFeatures(core: CoreServices, entries: Features): Partial<FeatureServices> {
  const services: { -readonly [F in FeatureName]?: FeatureServices[F] } = {};
  const create = <F extends FeatureName>(name: F): void => {
    const entry: FeatureEntry<F> | undefined = entries[name];
    if (entry) services[name] = entry.create(core);
  };
  Object.values(FEATURE_NAMES).forEach(create);
  return services;
}

/** `hub`, written to the two places v2 has for Sonic. Each key goes where the packaged configuration has it. */
function hubOverrides({ addresses = {}, wrappedNativeToken, ...shared }: HubSettings): ConfigOverrides {
  const { wrappedSonic, ...hubAddresses } = addresses;
  return {
    hub: { ...shared, wrappedNativeToken, addresses: hubAddresses },
    chains: { [HUB_CHAIN_KEY]: { ...shared, addresses: { walletRouter: addresses.walletRouter, wrappedSonic } } },
  };
}

/** What the options and the entries' settings add up to, each in the shape of the packaged configuration. */
function overridesOf(options: OptionsOf<Chains, Features>): ConfigOverrides[] {
  const { chains, features, hub, api, solver, relay, logger, analytics, fee } = options;
  const { swaps, moneyMarket, bridge, leverageYield, dex } = features;
  const given: ConfigOverrides[] = [
    { api, solver, relay, logger, analytics, fee },
    ...(hub ? [hubOverrides(hub)] : []),
    ...Object.values(chains).map(entry => ({ chains: entry.settings })),
    { swaps: swaps?.settings },
    { moneyMarket: moneyMarket?.settings },
    { bridge: bridge?.settings },
    { leverageYield: leverageYield?.settings },
    { dex: dex?.settings },
  ];
  return given.filter(overrides => Object.values(overrides).some(value => value !== undefined));
}

/** An instance: core, the chain types it was given and the features it was given. It holds no logic of its own. */
class SodaxInstance {
  public readonly instanceConfig: SodaxConfig;

  declare public readonly swaps: SwapService;
  declare public readonly moneyMarket: MoneyMarketService;
  declare public readonly migration: MigrationService;
  public readonly backendApi: BackendApiService;
  public readonly api: BackendApiService; // alias of `backendApi`
  declare public readonly bridge: BridgeService;
  declare public readonly staking: StakingService;
  declare public readonly partners: PartnerService;
  declare public readonly recovery: RecoveryService; // withdraws assets stuck in a hub wallet
  declare public readonly dex: DexService;
  declare public readonly sponsoring: SponsoringService;
  declare public readonly leverageYield: LeverageYieldService; // ERC-4626 leverage vaults on the hub
  public readonly config: ConfigService;

  public readonly hubProvider: HubProvider;
  public readonly spoke: SpokeService;

  constructor(options: OptionsOf<Chains, Features>) {
    assertListing(options);
    const chains = withoutUnset(options.chains);
    const features = withoutUnset(options.features);
    assertRequiredChainTypes(chains, features);
    // Client-side options are resolved once and handed to services so they survive the dynamic-config swap
    // in `config.initialize()`. They never reach the merged configuration.
    const logger = resolveLogger(options.logger);
    // No-op emitter unless `options.analytics` is set, so services can emit unconditionally.
    const analytics = resolveAnalytics(options.analytics);
    // Never merged, so the credential never lands on the publicly readable `instanceConfig`.
    const apiKey = options.apiKey || undefined;
    // Also the `userConfig` a future dynamic-config re-merge would use.
    const overrides = overridesOf({ ...options, chains, features }).reduce<ConfigOverrides | undefined>(
      (all, next) => (all ? merged(all, next) : next),
      undefined,
    );
    this.instanceConfig = overrides ? mergeSodaxConfig(sodaxConfig, overrides) : sodaxConfig;
    this.backendApi = new BackendApiService(this.instanceConfig.api, logger, { apiKey });
    this.api = this.backendApi;
    this.config = new ConfigService({
      api: this.backendApi,
      config: this.instanceConfig,
      userConfig: overrides,
      logger,
      analytics,
      fee: options.fee,
      apiKey,
    });
    const hubProvider = new EvmHubProvider({ config: this.config });
    this.hubProvider = hubProvider;
    this.spoke = new SpokeService({ config: this.config, hubProvider }, chains);

    const core = { config: this.config, hubProvider, spoke: this.spoke, backendApi: this.backendApi };
    Object.assign(this, createFeatures(core, features));
    throwWhereNotGiven<FeatureServices>(
      this,
      FEATURE_NAMES,
      name => `sodax.${name} was read, and "${name}" is not in \`features\`. Add it: ${howToList('features', name)}`,
    );
  }

  /**
   * Currently returns success without fetching backend config: chains and tokens stay those packaged with
   * this release, plus constructor overrides. For tokens listed later, use the `sodax.api.*` clients or upgrade.
   */
  public async initialize(): Promise<Result<void>> {
    return this.config.initialize();
  }
}

type UnlistedChainTypes<C> = Exclude<ChainTypeName, Listed<C>>;
type ServicesOfUnlisted<C> = { [T in UnlistedChainTypes<C>]: keyof ChainServicesOf<T> }[UnlistedChainTypes<C>];
/** The chain keys an instance made of the chain types `C` certainly acts on: the hub's, and those of each chain type. */
type KeysOf<C> = HubChainKey | ChainKeysOf<Listed<C> & ChainTypeName>;

/** The chain keys an instance made of the chain types `C` may act on: `KeysOf`, and those of each optional entry. */
type MayKeysOf<C> = HubChainKey | ChainKeysOf<KeysOfAny<C> & ChainTypeName>;

/** Makes an instance type exact: one that may act on more chains is refused. Only typed, never set at run time. */
type ActsOnAtMost<Keys> = { readonly '~listedChainKeys'?: Keys };

/** `sodax.spoke` without the services of the chain types that are not listed. */
type SpokeOf<C> = ([UnlistedChainTypes<C>] extends [never]
  ? SpokeService
  : Omit<SpokeService<KeysOf<C>>, ServicesOfUnlisted<C>>) &
  ActsOnAtMost<MayKeysOf<C>>;

type InstanceOf<C, F> = Omit<SodaxInstance, FeatureName | 'spoke'> & { readonly spoke: SpokeOf<C> } & {
  readonly [N in Listed<F> & FeatureName]: FeatureServices<KeysOf<C>>[N];
};

type SodaxConstructor = new <C extends Chains, F extends Features>(options: SodaxOptions<C, F>) => InstanceOf<C, F>;

/** Creates an instance from the chain types and the features it is given. Reading one it was not given throws. */
export const Sodax: SodaxConstructor = SodaxInstance;
/** The type of an instance. With no arguments it is the one that lists everything, as in v2. */
export type Sodax<C extends Chains = ChainEntries, F extends Features = FeatureEntries> = InstanceOf<C, F>;

/** An instance, as far as its type says which chains it acts on: its answer at run time, and a call that takes one. */
type ListsChains = { readonly spoke: Pick<SpokeService, 'isListed' | 'getLimit'> };

/** A function that takes the chain keys a call of `Spoke` acts on. Over a union of spokes it is one function each. */
type TakesKeysOf<Spoke> = Spoke extends { getLimit(token: string, chainId: infer Keys): unknown }
  ? (chainKey: Keys) => void
  : never;

/**
 * The chain keys an instance of type `S` certainly acts on, read from a call of `S` that takes the chain it acts on.
 * For a union of instance types they are the keys every member has.
 */
export type ListedChainKey<S extends ListsChains> =
  TakesKeysOf<S['spoke']> extends (chainKey: infer Keys) => void ? Keys : never;

/** The chain keys a spoke may act on, as an instance type states them. `unknown` where the type does not say. */
type MayActOn<Spoke> = Spoke extends ActsOnAtMost<infer Keys> ? Keys : unknown;

/** `S` where a yes and a no prove the same list: the keys it may act on are those it certainly does, and not all. */
type NamesOneList<S extends ListsChains> = [MayActOn<S['spoke']>] extends [ListedChainKey<S>]
  ? [SpokeChainKey] extends [ListedChainKey<S>]
    ? never
    : S
  : never;

/**
 * Whether `sodax` acts on `chainKey`: the hub, and every chain of a chain type it lists. It narrows the chain key
 * where the type of `sodax` names one list. It answers without narrowing where the type lists every chain type, has
 * an optional chain entry, is a union of instance types that list different chains, or is not an instance type.
 * The type of an instance follows the type of its `chains` record: one that holds more entries than its type names
 * builds an instance that lists more than its type says, and the answer is then yes for a chain the type leaves out.
 */
export function isListedChainKey<S extends ListsChains>(
  sodax: S & NamesOneList<S>,
  chainKey: SpokeChainKey,
): chainKey is ListedChainKey<S> & SpokeChainKey;
export function isListedChainKey(
  sodax: { readonly spoke: Pick<SpokeService, 'isListed'> },
  chainKey: SpokeChainKey,
): boolean;
export function isListedChainKey(
  sodax: { readonly spoke: Pick<SpokeService, 'isListed'> },
  chainKey: SpokeChainKey,
): boolean {
  return sodax.spoke.isListed(chainKey);
}
