import { describe, expect, it } from 'vitest';
import { decideRoute, type RouteDecision } from './sponsorRoute.js';

const SPONSORED = new Set([8453]);
const BASE = 8453;
const SONIC = 146;
const ADDR = '0x0000000000000000000000000000000000000001';
const NOT_SPONSORED_BATCH = 'Batched sends are not sponsored on this chain. Send each transaction on its own.';

type Args = { method: string; params?: unknown };

function decideOn(args: Args, walletChainId: number): RouteDecision {
  const route = decideRoute(args, SPONSORED);
  if (typeof route !== 'function') throw new Error(`expected a function for ${args.method}`);
  return route(walletChainId);
}

function decideNow(args: Args): RouteDecision {
  const route = decideRoute(args, SPONSORED);
  if (typeof route === 'function') throw new Error(`expected a decision for ${args.method}`);
  return route;
}

describe('decideRoute', () => {
  describe.each(['eth_sendTransaction', 'wallet_sendTransaction'])('%s', method => {
    it.each<{ params: unknown }>([
      { params: [{ to: ADDR }] },
      { params: undefined },
      { params: [] },
      { params: [null] },
      { params: [{ to: ADDR, chainId: null }] },
    ])('with no chainId ($params) sponsors on a sponsored chain and forwards elsewhere, pinned to the wallet chain', ({
      params,
    }) => {
      expect(decideOn({ method, params }, BASE)).toEqual({ kind: 'sponsor' });
      expect(decideOn({ method, params }, SONIC)).toEqual({ kind: 'forward', chainId: SONIC });
    });

    it.each(['0x2105', BASE])('with chainId %s sponsors on that chain and rejects on another', chainId => {
      const params = [{ to: ADDR, chainId }];

      expect(decideOn({ method, params }, BASE)).toEqual({ kind: 'sponsor' });
      const rejected = decideOn({ method, params }, SONIC);
      expect(rejected).toEqual({
        kind: 'reject',
        message: 'The transaction is for chain 8453, but the wallet is on chain 146.',
      });
    });

    it('rejects a non-numeric chainId even on a sponsored chain', () => {
      const decision = decideOn({ method, params: [{ to: ADDR, chainId: 'garbage' }] }, BASE);
      expect(decision.kind).toBe('reject');
    });
  });

  describe('wallet_sendCalls', () => {
    const method = 'wallet_sendCalls';
    const batchMismatch = (batch: number, wallet: number) =>
      `The batch is for chain ${batch}, but the wallet is on chain ${wallet}.`;

    it.each<{ name: string; params: unknown; walletChainId: number; expected: RouteDecision }>([
      {
        name: 'a sponsored batch on its chain',
        params: [{ chainId: '0x2105' }],
        walletChainId: BASE,
        expected: { kind: 'reject', message: NOT_SPONSORED_BATCH },
      },
      {
        name: 'a sponsored-chain batch on another chain',
        params: [{ chainId: '0x2105' }],
        walletChainId: SONIC,
        expected: { kind: 'reject', message: batchMismatch(BASE, SONIC) },
      },
      {
        name: 'an unsponsored batch on its chain',
        params: [{ chainId: '0x92' }],
        walletChainId: SONIC,
        expected: { kind: 'forward', chainId: SONIC },
      },
      {
        name: 'an unsponsored-chain batch on a sponsored chain',
        params: [{ chainId: '0x92' }],
        walletChainId: BASE,
        expected: { kind: 'reject', message: batchMismatch(SONIC, BASE) },
      },
      {
        name: 'a batch with no chainId on a sponsored chain',
        params: [{ calls: [] }],
        walletChainId: BASE,
        expected: { kind: 'reject', message: NOT_SPONSORED_BATCH },
      },
      {
        name: 'a batch with no chainId on an unsponsored chain',
        params: [{ calls: [] }],
        walletChainId: SONIC,
        expected: { kind: 'forward', chainId: SONIC },
      },
    ])('decides $name', ({ params, walletChainId, expected }) => {
      expect(decideOn({ method, params }, walletChainId)).toEqual(expected);
    });
  });

  describe('wallet_getCapabilities', () => {
    const method = 'wallet_getCapabilities';

    it.each<{ chainIds: string[]; expected: RouteDecision }>([
      { chainIds: ['0x2105'], expected: { kind: 'empty-capabilities' } },
      { chainIds: ['0x92'], expected: { kind: 'forward' } },
      { chainIds: ['0x92', '0x2105'], expected: { kind: 'empty-capabilities' } },
    ])('decides from the chain list $chainIds without the wallet chain', ({ chainIds, expected }) => {
      expect(decideNow({ method, params: [ADDR, chainIds] })).toEqual(expected);
    });

    it('without a chain list decides from the wallet chain', () => {
      expect(decideOn({ method, params: [ADDR] }, BASE)).toEqual({ kind: 'empty-capabilities' });
      expect(decideOn({ method, params: [ADDR] }, SONIC)).toEqual({ kind: 'forward' });
    });
  });

  it.each([
    'eth_sendRawTransaction',
    'personal_sign',
    'eth_signTypedData_v4',
    'eth_chainId',
    'eth_getTransactionReceipt',
  ])('forwards %s without the wallet chain', method => {
    expect(decideNow({ method, params: [] })).toEqual({ kind: 'forward' });
  });
});
