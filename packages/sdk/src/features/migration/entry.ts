import type { FeatureEntry } from '../../shared/entities/FeatureEntry.js';
import { MigrationService } from './MigrationService.js';

export const migration: FeatureEntry<'migration'> = {
  marker: 'sodax:feature:migration',
  requires: [],
  create: core => new MigrationService(core),
};
