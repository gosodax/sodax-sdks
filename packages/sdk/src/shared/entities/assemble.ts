import { sodaxConfig, type SodaxConfig, type SodaxOptions } from '@sodax/types';
import { BackendApiService } from '../../backendApi/BackendApiService.js';
import { resolveAnalytics } from '../analytics.js';
import type { ChainEntries } from '../chain/ChainEntry.js';
import { ConfigService } from '../config/index.js';
import { mergeSodaxConfig } from '../config/mergeSodaxConfig.js';
import { resolveLogger } from '../logger.js';
import { SpokeService } from '../services/spoke/SpokeService.js';
import { merged } from '../utils/merged.js';
import { throwWhereNotGiven } from '../utils/throwWhereNotGiven.js';
import { EvmHubProvider } from './EvmHubProvider.js';
import type { CoreServices, FeatureEntries, FeatureEntry, FeatureName, FeatureServices } from './FeatureEntry.js';

/** What an instance is made of. Core loads the code of none of it. */
export type Entries = {
  readonly chains: Partial<ChainEntries>;
  readonly features: Partial<FeatureEntries>;
};

/** An instance. A feature whose entry was not given throws when read. */
export type Assembled = CoreServices &
  FeatureServices & {
    readonly instanceConfig: SodaxConfig;
    readonly api: BackendApiService; // alias of `backendApi`
  };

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

function assertRequiredChainTypes({ chains, features }: Entries): void {
  for (const [name, feature] of Object.entries(features)) {
    const missing = feature.requires.find(chainType => !(chainType in chains));
    if (missing) throw new Error(`The feature "${name}" needs the chain type "${missing}": give its entry in chains.`);
  }
}

function createFeatures(core: CoreServices, entries: Partial<FeatureEntries>): Partial<FeatureServices> {
  const services: { -readonly [F in FeatureName]?: FeatureServices[F] } = {};
  const create = <F extends FeatureName>(name: F): void => {
    const entry: FeatureEntry<F> | undefined = entries[name];
    if (entry) services[name] = entry.create(core);
  };
  Object.values(FEATURE_NAMES).forEach(create);
  return services;
}

/** What the entries were given with `.with()`, each in the shape of the packaged configuration. */
function settingsOf({ chains, features }: Entries): SodaxOptions[] {
  const { swaps, moneyMarket, bridge, leverageYield, dex } = features;
  const given: SodaxOptions[] = [
    ...Object.values(chains).map(entry => ({ chains: entry.settings })),
    { swaps: swaps?.settings },
    { moneyMarket: moneyMarket?.settings },
    { bridge: bridge?.settings },
    { leverageYield: leverageYield?.settings },
    { dex: dex?.settings },
  ];
  return given.filter(settings => Object.values(settings).some(value => value !== undefined));
}

/** Builds an instance from the chain types and features it is handed, which may be none: the hub always works. */
export function assemble(options: SodaxOptions | undefined, entries: Entries): Assembled {
  assertRequiredChainTypes(entries);
  // Client-side options are resolved once and handed to services so they survive the dynamic-config swap
  // in `config.initialize()`; `mergeSodaxConfig` ignores these keys.
  const logger = resolveLogger(options?.logger);
  // No-op emitter unless `options.analytics` is set, so services can emit unconditionally.
  const analytics = resolveAnalytics(options?.analytics);
  const fee = options?.fee;
  // Kept out of the merge below so the credential never lands on the publicly readable `instanceConfig`.
  const apiKey = options?.apiKey || undefined;
  // Also the `userConfig` a future dynamic-config re-merge would use, so the strip survives it.
  const overrides = [...(options ? [{ ...options, apiKey: undefined }] : []), ...settingsOf(entries)];
  const mergeOptions = overrides.reduce<SodaxOptions | undefined>(
    (all, next) => (all ? merged(all, next) : next),
    undefined,
  );
  const instanceConfig = mergeOptions ? mergeSodaxConfig(sodaxConfig, mergeOptions) : sodaxConfig;
  const backendApi = new BackendApiService(instanceConfig.api, logger, { apiKey });
  const config = new ConfigService({
    api: backendApi,
    config: instanceConfig,
    userConfig: mergeOptions,
    logger,
    analytics,
    fee,
    apiKey,
  });
  const hubProvider = new EvmHubProvider({ config });
  const spoke = new SpokeService({ config, hubProvider }, entries.chains);
  const core = { config, hubProvider, spoke, backendApi };

  const instance = { instanceConfig, api: backendApi, ...core, ...createFeatures(core, entries.features) };
  throwWhereNotGiven<FeatureServices>(
    instance,
    FEATURE_NAMES,
    name => `sodax.${name} was read, and this instance was not given the feature "${name}".`,
  );
  return instance;
}
