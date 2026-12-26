import { getChainType, spokeChainConfig, type SpokeChainKey } from '@sodax/types';
import { vi } from 'vitest';
import type { ReceiptGrantRead } from '../delivery/Delivery.js';
import { delivery } from '../delivery/index.js';
import type { Sodax } from '../Sodax.js';
import { Erc20Service } from '../shared/services/erc-20/Erc20Service.js';
import parity from '../shared/utils/conversion-parity.fixture.json' with { type: 'json' };

export const UNKNOWN_CHAIN_KEY = 'not-a-chain';
export const SPENDER = '0x2222222222222222222222222222222222222222';

export type Scenario = {
  serviceFails?: boolean;
  receipt?: 'failure' | 'unreadable';
  resetFirst?: boolean;
  /** Nothing is granted until this question has built or sent an approval. */
  notGranted?: boolean;
};
export type Recorded = { calls: string[]; outcome: string };

/**
 * What a chain service is asked for approval, confirmation and limits: the fields each call reads, and what it
 * answers in a recording. Only those fields are logged, so a recording pins what reaches the chain and not the
 * key order or the extra keys of the object that carried it.
 */
const ASKED: Record<
  string,
  { reads?: readonly string[]; answer: (scenario: Scenario, state: { granted: boolean }) => unknown }
> = {
  isAllowanceValid: {
    reads: ['chainKey', 'token', 'amount', 'owner', 'spender'],
    answer: (_scenario, state) => ({ ok: true, value: state.granted }),
  },
  hasSufficientTrustline: { answer: (_scenario, state) => state.granted },
  requestTrustline: {
    reads: ['srcChainKey', 'srcAddress', 'token', 'amount', 'raw', 'walletProvider'],
    answer: (_scenario, state) => {
      state.granted = true;
      return 'trustline tx';
    },
  },
  getLimit: { answer: () => 5n },
  getAvailable: { answer: () => 6n },
  waitForTransactionReceipt: {
    reads: ['chainKey', 'txHash', 'pollingIntervalMs', 'maxTimeoutMs'],
    answer: scenario =>
      scenario.receipt === 'unreadable'
        ? { ok: false, error: new Error('receipt unreadable') }
        : { ok: true, value: { status: scenario.receipt ?? 'success' } },
  },
};
const PLAN_READS = ['token', 'owner', 'spender', 'amount', 'nativeToken', 'publicClient'];
const GRANT_READS = ['owner', 'token', 'amount'];

const statesReceiptGrant = <T extends { readonly receiptGrant: ReceiptGrantRead | null }>(
  entry: T,
): entry is T & { receiptGrant: ReceiptGrantRead } => entry.receiptGrant !== null;
const APPROVE_READS = ['token', 'amount', 'from', 'spender', 'raw', 'walletProvider', 'expectedChainId'];

/** The hub reads a feature makes to pick its spender. */
const HUB_ANSWERS: Record<string, string> = {
  getUserRouter: '0x3333333333333333333333333333333333333333',
  getUserHubWalletAddress: '0x4444444444444444444444444444444444444444',
};

/** Loose values reach every chain key, as an untyped caller's would. */
export function untyped(value: unknown): never {
  return value as never;
}

export const chainKeyOf = (chainKey: string): SpokeChainKey => untyped(chainKey);

export const chainTypeOf = (chainKey: string): string =>
  chainKey === UNKNOWN_CHAIN_KEY ? 'UNKNOWN' : getChainType(chainKeyOf(chainKey));

export function sampleAddress(chainKey: string): string {
  if (chainKey === UNKNOWN_CHAIN_KEY) return SPENDER;
  const row = parity.addresses.find(
    candidate => chainTypeOf(candidate.chainKey) === chainTypeOf(chainKey) && 'result' in candidate.encodeAddress,
  );
  if (!row) throw new Error(`no sample address for ${chainKey}`);
  return row.address;
}

/** The address of a token the chain lists under `symbol`. */
export function tokenOf(chainKey: SpokeChainKey, symbol: string): string {
  const token = Object.values(spokeChainConfig[chainKey].supportedTokens).find(
    candidate => candidate.symbol === symbol,
  );
  if (!token) throw new Error(`no ${symbol} on ${chainKey}`);
  return token.address;
}

export const nativeTokenOf = (chainKey: string): string =>
  chainKey === UNKNOWN_CHAIN_KEY ? SPENDER : spokeChainConfig[chainKeyOf(chainKey)].nativeToken;

/** The `reads` of an object argument in that order; any other argument as it is. */
const fieldsRead = (value: unknown, reads: readonly string[] | undefined): unknown =>
  reads && typeof value === 'object' && value !== null
    ? Object.fromEntries(reads.filter(field => field in value).map(field => [field, Reflect.get(value, field)]))
    : value;

export const printable = (value: unknown): string =>
  JSON.stringify(value, (_key, item) => {
    if (typeof item === 'bigint') return `${item}n`;
    if (typeof item === 'object' && item !== null && typeof Reflect.get(item, 'readContract') === 'function') {
      return '<public client>';
    }
    return item;
  });

// V8 words a TypeError differently between versions, so only its kind is pinned.
const describeError = (error: unknown): string => {
  if (error instanceof TypeError) return 'TypeError';
  if (!(error instanceof Error)) return printable(error);
  const code = Reflect.get(error, 'code');
  const context = Reflect.get(error, 'context');
  const detail = typeof code === 'string' ? ` [${code} ${printable(context)}]` : '';
  const cause = error.cause instanceof Error ? ` <- ${error.cause.message}` : '';
  return `Error: ${error.message}${detail}${cause}`;
};

function describeOutcome(outcome: unknown): string {
  if (typeof outcome === 'object' && outcome !== null && 'ok' in outcome) {
    if (outcome.ok === true && 'value' in outcome) return `ok ${printable(outcome.value)}`;
    if ('error' in outcome) return `error ${describeError(outcome.error)}`;
  }
  return `returns ${printable(outcome)}`;
}

/**
 * Replaces what answers a question about a chain today (the chain services, the read core makes for a recipient, the
 * ERC-20 helper and the hub reads that pick a spender) with doubles that log each call. These sit below `SpokeService`
 * and the features, so a recording made through them stays valid when the code between moves.
 */
export function recordChainQuestions(sodax: Sodax): {
  ask: (scenario: Scenario, run: () => unknown) => Promise<Recorded>;
  log: (call: string) => void;
} {
  const spoke = sodax.spoke;
  const services: Record<string, object> = {
    evm: spoke.evm,
    sonic: spoke.sonic,
    injective: spoke.injective,
    sui: spoke.sui,
    solana: spoke.solana,
    stellar: spoke.stellar,
    bitcoin: spoke.bitcoin,
    near: spoke.near,
    stacks: spoke.stacks,
    tron: spoke.tron,
    xrp: spoke.xrp,
    hedera: spoke.hedera,
    monad: spoke.monad,
    ton: spoke.ton,
    zcash: spoke.zcash,
    cardano: spoke.cardano,
  };
  let calls: string[] = [];
  let scenario: Scenario = {};
  const state = { granted: true };

  for (const [name, service] of Object.entries(services)) {
    for (const [method, { reads, answer }] of Object.entries(ASKED)) {
      if (typeof Reflect.get(service, method) !== 'function') continue;
      Reflect.set(service, method, async (...args: unknown[]) => {
        calls.push(`${name}.${method}(${args.map(arg => printable(fieldsRead(arg, reads))).join(', ')})`);
        if (scenario.serviceFails) throw new Error(`${name}.${method} failed`);
        return answer(scenario, state);
      });
    }
  }

  for (const [owner, target] of [
    ['hubProvider', sodax.hubProvider],
    ['hubProvider.service', sodax.hubProvider.service],
    ['sonic', spoke.sonic],
  ] as const) {
    for (const [method, answer] of Object.entries(HUB_ANSWERS)) {
      if (typeof Reflect.get(target, method) !== 'function') continue;
      Reflect.set(target, method, async (...args: unknown[]) => {
        calls.push(`${owner}.${method}(${args.map(printable).join(', ')})`);
        return answer;
      });
    }
  }

  // The grant of a recipient is read by core, for a destination whose chain type the instance may not have.
  // `delivery` is one object for every test file of a worker, so the double is a spy, which vitest restores per file.
  for (const [chainType, entry] of Object.entries(delivery)) {
    if (!statesReceiptGrant(entry)) continue;
    vi.spyOn(entry, 'receiptGrant').mockImplementation(async params => {
      calls.push(`delivery.${chainType}.receiptGrant(${printable(fieldsRead(params, GRANT_READS))})`);
      if (scenario.serviceFails) throw new Error(`delivery.${chainType}.receiptGrant failed`);
      return state.granted;
    });
  }

  vi.spyOn(Erc20Service, 'planApproval').mockImplementation(async params => {
    calls.push(`Erc20Service.planApproval(${printable(fieldsRead(params, PLAN_READS))})`);
    if (scenario.serviceFails) throw new Error('Erc20Service.planApproval failed');
    return scenario.resetFirst
      ? { resetAmount: 0n, approveAmount: params.amount, reason: 'reset-required' }
      : { approveAmount: params.amount, reason: 'zero-allowance' };
  });

  vi.spyOn(Erc20Service, 'approve').mockImplementation(async params => {
    calls.push(`Erc20Service.approve(${printable(fieldsRead(params, APPROVE_READS))})`);
    state.granted = true;
    return untyped(`approve ${params.amount}n tx`);
  });

  return {
    log: call => calls.push(call),
    ask: async (flags, run) => {
      calls = [];
      scenario = flags;
      state.granted = !flags.notGranted;
      let outcome: string;
      try {
        outcome = describeOutcome(await run());
      } catch (error) {
        outcome = `throws ${describeError(error)}`;
      }
      return { calls, outcome };
    },
  };
}
