import type { DeepPartial } from '@sodax/types';
import { merged } from './merged.js';

/** Returns a new object: arrays are replaced wholesale and `undefined` in `source` is skipped (keeps the default). */
export function deepMerge<T extends Record<string, unknown>>(target: T, source: DeepPartial<T>): T {
  return merged(target, source);
}
