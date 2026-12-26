import type { FeatureEntry } from '../../shared/entities/FeatureEntry.js';
import { BridgeService } from './BridgeService.js';

export const bridge: FeatureEntry<'bridge'> = {
  marker: 'sodax:feature:bridge',
  requires: [],
  create: core => new BridgeService(core),
};
