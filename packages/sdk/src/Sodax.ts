import type { Result, SodaxConfig, SodaxOptions } from '@sodax/types';
import { chains, features } from './all.js';
import type { BackendApiService } from './backendApi/BackendApiService.js';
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
import type { ConfigService } from './shared/config/ConfigService.js';
import { assemble } from './shared/entities/assemble.js';
import type { SpokeService } from './shared/services/spoke/SpokeService.js';
import type { HubProvider } from './shared/types/types.js';

/** An instance with every chain type and every feature. It holds no logic of its own: `assemble` builds it. */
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
    const instance = assemble(options, { chains, features });
    this.instanceConfig = instance.instanceConfig;
    this.backendApi = instance.backendApi;
    this.api = instance.api;
    this.config = instance.config;
    this.hubProvider = instance.hubProvider;
    this.spoke = instance.spoke;
    this.swaps = instance.swaps;
    this.moneyMarket = instance.moneyMarket;
    this.dex = instance.dex;
    this.migration = instance.migration;
    this.bridge = instance.bridge;
    this.staking = instance.staking;
    this.partners = instance.partners;
    this.recovery = instance.recovery;
    this.leverageYield = instance.leverageYield;
    this.sponsoring = instance.sponsoring;
  }

  /**
   * Currently returns success without fetching backend config: chains and tokens stay those packaged with
   * this release, plus constructor overrides. For tokens listed later, use the `sodax.api.*` clients or upgrade.
   */
  public async initialize(): Promise<Result<void>> {
    return this.config.initialize();
  }
}
