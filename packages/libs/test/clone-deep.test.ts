import { createRequire } from 'node:module';
import { Cl, makeUnsignedContractCall, Pc } from '@stacks/transactions';
import { describe, expect, it } from 'vitest';
import cloneDeep from '../src/stacks/replacements/clone-deep.js';

const require = createRequire(import.meta.url);
const lodashCloneDeep: (value: unknown) => unknown = require('lodash.clonedeep');

const ADDRESS = 'SP1D5PA98M0PF9Z4Q4N2CDTMTD7XSZ6GE7QQG5XBX';
const transaction = await makeUnsignedContractCall({
  contractAddress: ADDRESS,
  contractName: 'asset-manager',
  functionName: 'transfer',
  functionArgs: [Cl.uint(5), Cl.list([Cl.bufferFromHex('00ff')]), Cl.tuple({ to: Cl.some(Cl.principal(ADDRESS)) })],
  postConditions: [Pc.principal(ADDRESS).willSendEq(5).ustx()],
  publicKey: `02${'11'.repeat(32)}`,
  network: 'mainnet',
  fee: 300n,
  nonce: 7n,
});

describe('the replacement of lodash.clonedeep', () => {
  it('copies a transaction as lodash does, with its class', () => {
    const copy = cloneDeep(transaction);

    expect(copy).toStrictEqual(lodashCloneDeep(transaction));
    expect(copy).toStrictEqual(transaction);
    expect(copy).not.toBe(transaction);
  });

  it('shares no object with the original', () => {
    const original = { nested: { list: [1n, { deep: true }] }, bytes: new Uint8Array([1, 2]) };
    const copy = cloneDeep(original);
    original.nested.list.push(2n);
    original.bytes[0] = 9;

    expect(copy).toStrictEqual({ nested: { list: [1n, { deep: true }] }, bytes: new Uint8Array([1, 2]) });
  });

  it('keeps shared and circular references, and returns values that are not objects', () => {
    const shared = { id: 1 };
    const original: Record<string, unknown> = { first: shared, second: shared, empty: undefined, none: null };
    original.self = original;

    expect(cloneDeep(original)).toStrictEqual(lodashCloneDeep(original));
    for (const value of [1n, 'text', undefined, null, false]) expect(cloneDeep(value)).toBe(value);
  });
});
