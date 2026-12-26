import type { FeatureEntry } from '../../shared/entities/FeatureEntry.js';
import { PartnerService } from './PartnerService.js';

export const partners: FeatureEntry<'partners'> = {
  marker: 'sodax:feature:partners',
  requires: [],
  create: core => new PartnerService(core),
};
