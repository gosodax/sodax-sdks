import type { HubChainKey, SpokeChainKey } from '@sodax/types';
import type { ConfigService, HubProvider, SpokeService } from '../../shared/index.js';
import { PartnerFeeClaimService, type PartnerFeeClaimServiceConstructorParams } from './PartnerFeeClaimService.js';

export type PartnerServiceConfig = {
  feeClaim?: PartnerFeeClaimServiceConstructorParams;
};

export type PartnerServiceConstructorParams<Keys extends SpokeChainKey = SpokeChainKey> = {
  config: ConfigService;
  hubProvider: HubProvider;
  spoke: SpokeService<Keys>;
};

/** Partner fee operations; exposed as `sodax.partners`. */
export class PartnerService {
  public readonly feeClaim: PartnerFeeClaimService;
  public readonly config: ConfigService;

  /** Acts on the hub alone, so a spoke typed for fewer chains fits. */
  constructor(params: PartnerServiceConstructorParams<HubChainKey>);
  constructor(params: PartnerServiceConstructorParams);
  constructor({ config, hubProvider, spoke }: PartnerServiceConstructorParams<HubChainKey>) {
    this.config = config;
    this.feeClaim = new PartnerFeeClaimService({
      config: config,
      hubProvider: hubProvider,
      spoke: spoke,
    });
  }
}
