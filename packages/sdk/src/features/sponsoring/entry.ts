import type { FeatureEntry } from '../../shared/entities/FeatureEntry.js';
import { SponsoringService } from './SponsoringService.js';

export const sponsoring: FeatureEntry<'sponsoring'> = {
  marker: 'sodax:feature:sponsoring',
  requires: ['stellar'],
  // Sponsored activation never touches the hub.
  create: ({ config, spoke, backendApi }) => new SponsoringService({ config, spoke, api: backendApi }),
};
