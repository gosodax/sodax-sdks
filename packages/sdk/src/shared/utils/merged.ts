const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `source` over `target`, in a new object: arrays are replaced wholesale and `undefined` in `source` is skipped. */
export function merged<T extends object>(target: T, source: object): T {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    const current: unknown = Reflect.get(target, key);
    patch[key] = isPlainObject(current) && isPlainObject(value) ? merged(current, value) : value;
  }
  return { ...target, ...patch };
}
