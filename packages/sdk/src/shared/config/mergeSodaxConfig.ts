import type { DeepPartial, SodaxConfig, SodaxDefaultConfig, SodaxOptionalConfig } from '@sodax/types';
import { deepMerge } from '../utils/deepMerge.js';

/** What an instance's options and its entries' settings add up to, in the shape of the packaged configuration. */
export type ConfigOverrides = DeepPartial<SodaxDefaultConfig> & SodaxOptionalConfig;

/**
 * Deep-merges user overrides over a full base. A `partnerFee` override must be a complete `PartnerFee` (never on the
 * base, so no variant hybrid); the global `fee` and `apiKey` are held on `ConfigService`, not merged here.
 */
export function mergeSodaxConfig(base: SodaxDefaultConfig, override: ConfigOverrides): SodaxConfig {
  return deepMerge<SodaxConfig>(base, override);
}
