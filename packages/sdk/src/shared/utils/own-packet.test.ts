import { describe, expect, it } from 'vitest';
import { ChainKeys, type Hex } from '@sodax/types';
import { toHex, toRlp, zeroAddress } from 'viem';
import type { RelayExtraData } from '../types/relay-types.js';
import { depositorPacketSelector, foreignPacketCheck, ownPacketMatcher } from './own-packet.js';

const BASE = ChainKeys.BASE_MAINNET;
const TOKEN = '0x1111111111111111111111111111111111111111';
const USER = '0x2222222222222222222222222222222222222222';
const MY_TARGET = '0xaBcDef0123456789aBcDef0123456789aBcDef01';
const OTHER_TARGET = '0x3333333333333333333333333333333333333333';
const MINE: Hex = '0xABCDEF0123456789';
const OTHERS: Hex = '0xABCDEF0123456788';

/** A deposit's payload as the relay returns it: RLP `[token, from, to, amount, data]`, without `0x`. */
const depositPayload = (data: Hex, to: Hex = MY_TARGET): string => toRlp([TOKEN, USER, to, toHex(5n), data]).slice(2);
const relayData = (payload: string | undefined, address: string | undefined = MY_TARGET) =>
  ({ address, payload }) as RelayExtraData;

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
      expect(ownPacketMatcher(BASE, relayData(data))?.({ payload })).toBe(own);
    }
  });

  it.each([undefined, null, 42])('does not match or throw on a %s payload', payload => {
    expect(ownPacketMatcher(BASE, relayData(MINE))?.({ payload: payload as never })).toBe(false);
  });

  it.each(CANNOT_TELL)('is undefined for $why', ({ chainKey, data }) => {
    expect(ownPacketMatcher(chainKey, relayData(data))).toBeUndefined();
  });

  it('is undefined without relay data', () => {
    expect(ownPacketMatcher(BASE, undefined)).toBeUndefined();
  });

  const BARE = MINE.slice(2);
  const bareTarget = (address: string) => address.slice(2).toLowerCase();
  it.each([
    { name: 'a deposit to another target', payload: depositPayload(MINE, OTHER_TARGET), own: false },
    {
      name: "a deposit to my target through the hub asset manager's packet",
      payload: depositPayload(MINE),
      dst_address: bareTarget(OTHER_TARGET),
      own: true,
    },
    { name: 'a bare message to my target', payload: BARE, dst_address: bareTarget(MY_TARGET), own: true },
    { name: 'a bare message to another target', payload: BARE, dst_address: bareTarget(OTHER_TARGET), own: false },
    { name: 'a bare message without dst_address', payload: BARE, own: true },
    {
      name: 'a bare message whose dst_address is not a 20-byte hex',
      payload: BARE,
      dst_address: OTHER_TARGET.slice(2).padStart(64, '0'),
      own: true,
    },
    { name: 'my data in a payload that is not RLP', payload: `f846${BARE}`, own: true },
    { name: 'my data in an RLP list of another shape', payload: toRlp([TOKEN, USER, OTHER_TARGET, MINE]), own: true },
  ])('with the same data, $name: $own', ({ payload, dst_address, own }) => {
    expect(ownPacketMatcher(BASE, relayData(MINE))?.({ payload, dst_address })).toBe(own);
  });

  it.each([
    { name: 'missing', data: { payload: MINE } as RelayExtraData },
    { name: 'not a 20-byte hex', data: relayData(MINE, '0x1234') },
  ])('compares the data alone when my address is $name', ({ data }) => {
    const isOwn = ownPacketMatcher(BASE, data);
    expect(isOwn?.({ payload: depositPayload(MINE, OTHER_TARGET) })).toBe(true);
    expect(isOwn?.({ payload: depositPayload(OTHERS) })).toBe(false);
  });
});

describe('depositorPacketSelector', () => {
  const ME = MY_TARGET;
  const from = (sender: Hex, token: Hex = TOKEN) => ({
    payload: toRlp([token, sender, OTHER_TARGET, toHex(5n), MINE]).slice(2),
  });
  const mine = from(ME);
  const others = from(USER);
  const bare = { payload: MINE.slice(2) };
  const native = from(ME, zeroAddress);

  it.each([
    { name: 'my deposit listed last', packets: [others, mine], picked: mine },
    { name: 'my native-token deposit', packets: [others, native], picked: native },
    { name: 'my deposit after a message whose sender cannot be read', packets: [bare, mine], picked: mine },
    { name: "only another user's deposit", packets: [others], picked: undefined },
    { name: 'a lone packet whose sender cannot be read', packets: [bare], picked: bare },
    { name: 'several packets, none of them readably mine', packets: [bare, others], picked: undefined },
    { name: 'no packet', packets: [], picked: undefined },
  ])('$name', ({ packets, picked }) => {
    expect(depositorPacketSelector(BASE, ME)?.(packets)).toBe(picked);
  });

  it.each([undefined, null, 42])('takes a lone %s payload without throwing', payload => {
    const packet = { payload: payload as never };
    expect(depositorPacketSelector(BASE, ME)?.([packet])).toBe(packet);
  });

  it.each([
    { why: 'no address', chainKey: BASE, address: undefined },
    { why: 'an address that is not a 20-byte hex', chainKey: BASE, address: '0x1234' },
    { why: 'a source that is not an EVM spoke', chainKey: ChainKeys.SONIC_MAINNET, address: ME },
  ])('is undefined for $why', ({ chainKey, address }) => {
    expect(depositorPacketSelector(chainKey, address)).toBeUndefined();
  });
});

describe('foreignPacketCheck', () => {
  it.each([
    { name: "another user's packet", result: { packetData: { payload: depositPayload(OTHERS) } }, foreign: true },
    {
      name: 'the same data to another target',
      result: { packetData: { payload: depositPayload(MINE, OTHER_TARGET) } },
      foreign: true,
    },
    { name: 'my packet', result: { packetData: { payload: depositPayload(MINE) } }, foreign: false },
    { name: 'no packetData', result: {}, foreign: false },
  ])('$name: $foreign', ({ result, foreign }) => {
    expect(foreignPacketCheck(BASE, relayData(MINE))?.(result)).toBe(foreign);
  });

  it.each(CANNOT_TELL)('is undefined for $why', ({ chainKey, data }) => {
    expect(foreignPacketCheck(chainKey, relayData(data))).toBeUndefined();
  });
});
