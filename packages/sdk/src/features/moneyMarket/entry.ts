import type { FeatureEntry } from '../../shared/entities/FeatureEntry.js';
import { MoneyMarketService } from './MoneyMarketService.js';

export const moneyMarket: FeatureEntry<'moneyMarket'> = {
  marker: 'sodax:feature:moneyMarket',
  requires: [],
  create: core => new MoneyMarketService(core),
};
