import { Buffer } from 'buffer';

/** `buf.subarray(start, end)` typed as `Buffer`; the `buffer` package declares `subarray` as returning `Uint8Array`. */
export function subBuffer(buf: Buffer, start?: number, end?: number): Buffer {
  const view = buf.subarray(start, end);
  return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
}
