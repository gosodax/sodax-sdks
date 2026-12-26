import { createHash } from 'node:crypto';

function printable(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') return `${value}n`;
  if (value instanceof Map) return { map: [...value] };
  if (value instanceof Set) return { set: [...value] };
  if (value === undefined) return '<undefined>';
  if (typeof value === 'function') return '<function>';
  return value;
}

/** One line for any value, so a fixture records content without holding it. Key order and array order count. */
export const digest = (value: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(value, printable) ?? '<undefined>')
    .digest('hex');
