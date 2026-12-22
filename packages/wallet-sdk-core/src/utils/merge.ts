/**
 * Merges config layers from least to most specific, at the top level only: nested objects are replaced whole. An
 * `undefined` value means "no preference" and keeps the previous layer's.
 */
export function shallowMerge<T extends object>(...layers: Array<T | undefined>): T {
  const result = {} as T;
  for (const layer of layers) {
    if (layer === undefined) continue;
    for (const key of Object.keys(layer) as Array<keyof T>) {
      const value = layer[key];
      if (value !== undefined) result[key] = value;
    }
  }
  return result;
}
