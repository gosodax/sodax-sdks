import { type FeatureEntry, featureEntry } from '../../shared/entities/FeatureEntry.js';
import { DexService } from './DexService.js';

export const dex: FeatureEntry<'dex'> = featureEntry<'dex'>({
  marker: 'sodax:feature:dex',
  requires: [],
  create: core => new DexService(core),
});
