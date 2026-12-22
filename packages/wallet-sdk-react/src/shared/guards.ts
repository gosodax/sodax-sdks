export type UnknownRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null;
}

export function hasFunctionProperty<Key extends string>(
  value: unknown,
  key: Key,
): value is UnknownRecord & Record<Key, (...args: unknown[]) => unknown> {
  return isRecord(value) && typeof value[key] === 'function';
}

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}
