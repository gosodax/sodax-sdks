import { type FeatureEntry, featureEntry } from '../../shared/entities/FeatureEntry.js';
import { LeverageYieldService } from './LeverageYieldService.js';

export const leverageYield: FeatureEntry<'leverageYield'> = featureEntry<'leverageYield'>({
  marker: 'sodax:feature:leverageYield',
  requires: [],
  create: core => new LeverageYieldService(core),
});
