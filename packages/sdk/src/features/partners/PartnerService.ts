import type { HubChainKey } from '@sodax/types';
import type { ConfigService, HubProvider, SpokeService } from '../../shared/index.js';
import { PartnerFeeClaimService, type PartnerFeeClaimServiceConstructorParams } from './PartnerFeeClaimService.js';

export type PartnerServiceConfig = {
  feeClaim?: PartnerFeeClaimServiceConstructorParams;
};

export type PartnerServiceConstructorParams = {
  config: ConfigService;
  hubProvider: HubProvider;
  spoke: SpokeService<HubChainKey>;
};

/** Partner fee operations; exposed as `sodax.partners`. */
export class PartnerService {
  public readonly feeClaim: PartnerFeeClaimService;
  public readonly config: ConfigService;

  constructor({ config, hubProvider, spoke }: PartnerServiceConstructorParams) {
    this.config = config;
    this.feeClaim = new PartnerFeeClaimService({
      config: config,
      hubProvider: hubProvider,
      spoke: spoke,
    });
  }
}
