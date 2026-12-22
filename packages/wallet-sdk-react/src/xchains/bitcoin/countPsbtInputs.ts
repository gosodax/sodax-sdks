import { Buffer } from 'buffer';

const MAGIC_BYTES = 5;
const TX_VERSION_BYTES = 4;
const UNSIGNED_TX_KEY = 0x00;
const FALLBACK_INPUT_COUNT = 1;
const LARGEST_SINGLE_BYTE_COMPACT_SIZE = 0xfc;
const COMPACT_SIZE_EXTRA_BYTES = new Map([
  [0xfd, 2],
  [0xfe, 4],
  [0xff, 8],
]);

/** Counts the inputs of a base64 PSBT from its unsigned transaction; assumes one input when the layout is unexpected. */
export function countPsbtInputs(psbtBase64: string): number {
  const data = Buffer.from(psbtBase64, 'base64');
  const byteAt = (offset: number): number => data[offset] ?? 0;

  const keyLength = byteAt(MAGIC_BYTES);
  if (keyLength !== 1 || data[MAGIC_BYTES + 1] !== UNSIGNED_TX_KEY) return FALLBACK_INPUT_COUNT;

  const txLengthOffset = MAGIC_BYTES + 2;
  const txOffset = txLengthOffset + 1 + (COMPACT_SIZE_EXTRA_BYTES.get(byteAt(txLengthOffset)) ?? 0);
  const inputCount = byteAt(txOffset + TX_VERSION_BYTES);
  return inputCount <= LARGEST_SINGLE_BYTE_COMPACT_SIZE ? inputCount : FALLBACK_INPUT_COUNT;
}
