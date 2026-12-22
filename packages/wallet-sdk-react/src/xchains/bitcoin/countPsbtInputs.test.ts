import { Buffer } from 'buffer';
import { describe, expect, it } from 'vitest';
import { countPsbtInputs } from './countPsbtInputs.js';

const MAGIC = [0x70, 0x73, 0x62, 0x74, 0xff];
const UNSIGNED_TX_KEY = [0x01, 0x00];
const TX_VERSION = [0x02, 0x00, 0x00, 0x00];

const psbt = (...parts: number[][]): string => Buffer.from(parts.flat()).toString('base64');

describe('countPsbtInputs', () => {
  it.each([
    ['one byte', [0x3c]],
    ['0xfd + two bytes', [0xfd, 0x2c, 0x01]],
    ['0xfe + four bytes', [0xfe, 0x00, 0x00, 0x01, 0x00]],
    ['0xff + eight bytes', [0xff, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00]],
  ])('reads the input count when the transaction length takes %s', (_, txLength) => {
    expect(countPsbtInputs(psbt(MAGIC, UNSIGNED_TX_KEY, txLength, TX_VERSION, [3]))).toBe(3);
  });

  it('reads the largest single-byte count and falls back to one input above it', () => {
    expect(countPsbtInputs(psbt(MAGIC, UNSIGNED_TX_KEY, [0x3c], TX_VERSION, [0xfc]))).toBe(0xfc);
    expect(countPsbtInputs(psbt(MAGIC, UNSIGNED_TX_KEY, [0x3c], TX_VERSION, [0xfd, 0xfd, 0x00]))).toBe(1);
  });

  it('falls back to one input when the first global key is not the unsigned transaction', () => {
    expect(countPsbtInputs(psbt(MAGIC, [0x01, 0xfb], [0x04], TX_VERSION, [3]))).toBe(1);
    expect(countPsbtInputs(psbt(MAGIC, [0x02, 0x00], [0x04], TX_VERSION, [3]))).toBe(1);
    expect(countPsbtInputs('')).toBe(1);
  });
});
