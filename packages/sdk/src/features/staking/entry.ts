import type { FeatureEntry } from '../../shared/entities/FeatureEntry.js';
import { StakingService } from './StakingService.js';

export const staking: FeatureEntry<'staking'> = {
  marker: 'sodax:feature:staking',
  requires: [],
  create: core => new StakingService(core),
};
