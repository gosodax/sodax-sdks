import { describe, expect, it } from 'vitest';
import { createConnection, createTransaction, PublicKey } from '../src/index.js';
import { isObjectOf } from '../src/rpc/guards.js';
import upstream from './fixtures/upstream.json' with { type: 'json' };
import { slimLibrary } from './library.js';
import { type RpcLibrary, runRpcScenario, SCENARIOS } from './rpc-scenarios.js';
import { runScenarios } from './scenarios.js';

const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const isRecord = isObjectOf<Record<string, unknown>>({});

describe('keys, tokens, instructions and transactions match upstream', () => {
  const actual = asJson(runScenarios(slimLibrary));
  it.each(Object.entries(upstream.core))('%s', (name, expected) => {
    expect(isRecord(actual) && actual[name]).toEqual(expected);
  });
});

const rpcLibrary: RpcLibrary = {
  connect: (commitment, fetch) => createConnection('https://rpc.example', { commitment, fetch }),
  call: async (connection, method, args) => Reflect.apply(connection[method], connection, args),
  key: value => new PublicKey(value),
  transaction: () => {
    const payerKey = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
    const recentBlockhash = '11111111111111111111111111111111';
    return createTransaction({ payerKey, recentBlockhash, instructions: [] });
  },
};

describe('RPC requests, results and errors match upstream', () => {
  const expected: Record<string, unknown> = upstream.rpc;
  it.each(SCENARIOS)('$name', async scenario => {
    expect(await runRpcScenario(rpcLibrary, scenario)).toEqual(expected[scenario.name]);
  });
});
