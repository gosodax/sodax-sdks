import type { SpokeChainKey } from '@sodax/types';
import type { ConfigService } from '../../shared/config/ConfigService.js';
import { AssetService } from './AssetService.js';
import { ClService } from './ConcentratedLiquidityService.js';
import type { HubProvider } from '../../shared/types/types.js';
import type { SpokeService } from '../../shared/index.js';

export type DexServiceConstructorParams<Keys extends SpokeChainKey = SpokeChainKey> = {
  config: ConfigService;
  hubProvider: HubProvider;
  spoke: SpokeService<Keys>;
};

/**
 * DEX facade: `assetService` (pool-token wrap/unwrap) and `clService` (concentrated liquidity); pools live on the hub.
 * @namespace SodaxFeatures
 */
export class DexService<in Keys extends SpokeChainKey = SpokeChainKey> {
  public readonly assetService: AssetService<Keys>;
  public readonly clService: ClService<Keys>;

  constructor({ config, hubProvider, spoke }: DexServiceConstructorParams<Keys>) {
    this.assetService = new AssetService({
      hubProvider: hubProvider,
      config: config,
      spoke: spoke,
    });
    this.clService = new ClService({
      hubProvider: hubProvider,
      config: config,
      spoke: spoke,
    });
  }
}
