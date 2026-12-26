import type { FeatureEntry } from '../../shared/entities/FeatureEntry.js';
import { RecoveryService } from './RecoveryService.js';

export const recovery: FeatureEntry<'recovery'> = {
  marker: 'sodax:feature:recovery',
  requires: [],
  create: core => new RecoveryService(core),
};
