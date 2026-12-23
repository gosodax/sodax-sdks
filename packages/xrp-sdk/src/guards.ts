export const isString = (value: unknown): value is string => typeof value === 'string';

export const isNumber = (value: unknown): value is number => typeof value === 'number';

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** A list with at least one item. */
export const isFilledArray = (value: unknown): value is unknown[] => Array.isArray(value) && value.length > 0;
