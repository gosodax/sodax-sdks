/**
 * Stands in for `lodash.clonedeep`. Copies what a Stacks transaction is made of: plain and class objects, arrays and
 * byte arrays. Like lodash, it keeps each object's prototype and the references that parts of the value share.
 */
export default function cloneDeep(value: unknown, copies = new Map<object, object>()): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const known = copies.get(value);
  if (known) return known;
  if (value instanceof Uint8Array) return new Uint8Array(value);

  const copy: object = Array.isArray(value) ? [] : Object.create(Object.getPrototypeOf(value));
  copies.set(value, copy);
  for (const [key, item] of Object.entries(value)) Reflect.set(copy, key, cloneDeep(item, copies));
  return copy;
}
