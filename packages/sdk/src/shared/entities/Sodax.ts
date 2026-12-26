import { SwapService } from '../../features/swaps/SwapService.js';
import { MigrationService } from '../../features/migration/MigrationService.js';
import { BackendApiService } from '../../backendApi/BackendApiService.js';
import { BridgeService } from '../../features/bridge/BridgeService.js';
import { StakingService } from '../../features/staking/StakingService.js';
import { DexService } from '../../features/dex/DexService.js';
import { SpokeService } from '../services/spoke/SpokeService.js';
import { EvmHubProvider } from './EvmHubProvider.js';
import { MoneyMarketService } from '../../features/moneyMarket/MoneyMarketService.js';
import { sodaxConfig, type Result, type SodaxConfig, type SodaxOptions } from '@sodax/types';
import type { HubProvider } from '../types/types.js';
import { ConfigService } from '../config/index.js';
import { mergeSodaxConfig } from '../config/mergeSodaxConfig.js';
import { resolveLogger } from '../logger.js';
import { resolveAnalytics } from '../analytics.js';
import { PartnerService } from '../../features/partners/PartnerService.js';
import { RecoveryService } from '../../features/recovery/RecoveryService.js';
import { LeverageYieldService } from '../../features/leverageYield/LeverageYieldService.js';
import { SponsoringService } from '../../features/sponsoring/SponsoringService.js';

export class Sodax {
  public readonly instanceConfig: SodaxConfig;

  public readonly swaps: SwapService;
  public readonly moneyMarket: MoneyMarketService;
  public readonly migration: MigrationService;
  public readonly backendApi: BackendApiService;
  public readonly api: BackendApiService; // alias of `backendApi`
  public readonly bridge: BridgeService;
  public readonly staking: StakingService;
  public readonly partners: PartnerService;
  public readonly recovery: RecoveryService; // withdraws assets stuck in a hub wallet
  public readonly dex: DexService;
  public readonly sponsoring: SponsoringService;
  public readonly leverageYield: LeverageYieldService; // ERC-4626 leverage vaults on the hub
  public readonly config: ConfigService;

  public readonly hubProvider: HubProvider;
  public readonly spoke: SpokeService;

  constructor(options?: SodaxOptions) {
    // Client-side options are resolved once and handed to services so they survive the dynamic-config swap
    // in `config.initialize()`; `mergeSodaxConfig` ignores these keys.
    const logger = resolveLogger(options?.logger);
    // No-op emitter unless `options.analytics` is set, so services can emit unconditionally.
    const analytics = resolveAnalytics(options?.analytics);
    const fee = options?.fee;
    // Kept out of the merge below so the credential never lands on the publicly readable `instanceConfig`.
    const apiKey = options?.apiKey || undefined;
    // Also the `userConfig` a future dynamic-config re-merge would use, so the strip survives it.
    const mergeOptions = options ? { ...options, apiKey: undefined } : undefined;
    this.instanceConfig = mergeOptions ? mergeSodaxConfig(sodaxConfig, mergeOptions) : sodaxConfig;
    this.backendApi = new BackendApiService(this.instanceConfig.api, logger, { apiKey });
    this.api = this.backendApi;
    this.config = new ConfigService({
      api: this.backendApi,
      config: this.instanceConfig,
      userConfig: mergeOptions,
      logger,
      analytics,
      fee,
      apiKey,
    });

    this.hubProvider = new EvmHubProvider({ config: this.config });
    this.spoke = new SpokeService({ config: this.config, hubProvider: this.hubProvider });
    this.swaps = new SwapService({
      config: this.config,
      hubProvider: this.hubProvider,
      spoke: this.spoke,
      backendApi: this.backendApi,
    });

    this.moneyMarket = new MoneyMarketService({
      config: this.config,
      hubProvider: this.hubProvider,
      spoke: this.spoke,
    });

    this.dex = new DexService({
      config: this.config,
      hubProvider: this.hubProvider,
      spoke: this.spoke,
    });

    this.migration = new MigrationService({
      hubProvider: this.hubProvider,
      config: this.config,
      spoke: this.spoke,
    });
    this.bridge = new BridgeService({
      hubProvider: this.hubProvider,
      config: this.config,
      spoke: this.spoke,
      backendApi: this.backendApi,
    });
    this.staking = new StakingService({ hubProvider: this.hubProvider, config: this.config, spoke: this.spoke });
    this.partners = new PartnerService({
      hubProvider: this.hubProvider,
      config: this.config,
      spoke: this.spoke,
    });
    this.recovery = new RecoveryService({
      hubProvider: this.hubProvider,
      config: this.config,
      spoke: this.spoke,
    });
    this.leverageYield = new LeverageYieldService({
      hubProvider: this.hubProvider,
      config: this.config,
      spoke: this.spoke,
      backendApi: this.backendApi,
    });
    // Sponsored activation never touches the hub.
    this.sponsoring = new SponsoringService({
      config: this.config,
      spoke: this.spoke,
      api: this.backendApi,
    });
  }

  /**
   * Currently returns success without fetching backend config: chains and tokens stay those packaged with
   * this release, plus constructor overrides. For tokens listed later, use the `sodax.api.*` clients or upgrade.
   */
  public async initialize(): Promise<Result<void>> {
    return this.config.initialize();
  }
}
