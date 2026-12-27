import { type FeatureEntry, featureEntry } from '../../shared/entities/FeatureEntry.js';
import { SwapService } from './SwapService.js';

export const swaps: FeatureEntry<'swaps'> = featureEntry<'swaps'>({
  marker: 'sodax:feature:swaps',
  requires: [],
  create: core => new SwapService(core),
});
