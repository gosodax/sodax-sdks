import { describe, expect, it } from 'vitest';
import { ChainKeys, type Hex } from '@sodax/types';
import { toHex, toRlp } from 'viem';
import { foreignPacketCheck, ownPacketMatcher } from './own-packet.js';

const BASE = ChainKeys.BASE_MAINNET;
const TOKEN = '0x1111111111111111111111111111111111111111';
const USER = '0x2222222222222222222222222222222222222222';
const MINE: Hex = '0xABCDEF0123456789';
const OTHERS: Hex = '0xABCDEF0123456788';

/** A deposit's payload as the relay returns it: RLP `[token, from, to, amount, data]`, without `0x`. */
const depositPayload = (data: Hex): string => toRlp([TOKEN, USER, USER, toHex(5n), data]).slice(2);

const CANNOT_TELL = [
  { why: 'undefined data', chainKey: BASE, data: undefined },
  { why: 'empty data', chainKey: BASE, data: '' },
  { why: 'bare 0x data', chainKey: BASE, data: '0x' },
  { why: 'a Solana source', chainKey: ChainKeys.SOLANA_MAINNET, data: MINE },
  { why: 'a Bitcoin source', chainKey: ChainKeys.BITCOIN_MAINNET, data: MINE },
  { why: 'an MPC-relay EVM source (Monad)', chainKey: ChainKeys.MONAD_MAINNET, data: MINE },
  { why: 'a Sonic source', chainKey: ChainKeys.SONIC_MAINNET, data: MINE },
];

describe('ownPacketMatcher', () => {
  it.each([
    { name: 'a deposit holding my data', payload: depositPayload(MINE), own: true },
    { name: 'a bare message that is my data', payload: MINE.slice(2), own: true },
    { name: 'an upper-case payload with 0x', payload: `0x${depositPayload(MINE).toUpperCase()}`, own: true },
    { name: "another user's deposit", payload: depositPayload(OTHERS), own: false },
    { name: 'my data in the middle of a payload', payload: `${depositPayload(MINE)}00`, own: false },
    { name: 'an empty payload', payload: '', own: false },
  ])('$name: $own', ({ payload, own }) => {
    for (const data of [MINE, MINE.toLowerCase(), MINE.slice(2)]) {
      expect(ownPacketMatcher(BASE, data)?.({ payload })).toBe(own);
    }
  });

  it.each([undefined, null, 42])('does not match or throw on a %s payload', payload => {
    expect(ownPacketMatcher(BASE, MINE)?.({ payload: payload as never })).toBe(false);
  });

  it.each(CANNOT_TELL)('is undefined for $why', ({ chainKey, data }) => {
    expect(ownPacketMatcher(chainKey, data)).toBeUndefined();
  });
});

describe('foreignPacketCheck', () => {
  it.each([
    { name: "another user's packet", result: { packetData: { payload: depositPayload(OTHERS) } }, foreign: true },
    { name: 'my packet', result: { packetData: { payload: depositPayload(MINE) } }, foreign: false },
    { name: 'no packetData', result: {}, foreign: false },
  ])('$name: $foreign', ({ result, foreign }) => {
    expect(foreignPacketCheck(BASE, MINE)?.(result)).toBe(foreign);
  });

  it.each(CANNOT_TELL)('is undefined for $why', ({ chainKey, data }) => {
    expect(foreignPacketCheck(chainKey, data)).toBeUndefined();
  });
});
