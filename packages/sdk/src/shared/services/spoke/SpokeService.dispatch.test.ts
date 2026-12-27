/**
 * Pins what `SpokeService` does for every chain key: which chain service it calls, with what, and what it returns.
 * The fixture was recorded before chains had a typed contract. Record it again only for a deliberate behaviour change:
 * `RECORD_DISPATCH_FIXTURE=1 npx vitest run src/shared/services/spoke/SpokeService.dispatch.test.ts`
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CHAIN_KEYS, getChainType, spokeChainConfig, type SpokeChainKey } from '@sodax/types';
import { keccak256 } from 'viem';
import { Sodax } from '../../../Sodax.js';
import parity from '../../utils/conversion-parity.fixture.json' with { type: 'json' };
import recorded from './SpokeService.dispatch.fixture.json' with { type: 'json' };
import { chains, features } from '../../../all.js';

const FIXTURE_PATH = fileURLToPath(new URL('./SpokeService.dispatch.fixture.json', import.meta.url));
const UNKNOWN_CHAIN_KEY = 'not-a-chain';
const HUB_WALLET = '0x1111111111111111111111111111111111111111';

const sodax = new Sodax({ chains, features });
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
  hubProvider: sodax.hubProvider.service,
};

const DISPATCHED_METHODS = [
  'estimateGas',
  'deposit',
  'getDeposit',
  'getWalletBalance',
  'getWalletBalances',
  'sendMessage',
  'waitForTransactionReceipt',
  'getDepositRecord',
  'submitDeposit',
  'getWithdrawalRecord',
];

type Scenario = { serviceFails?: boolean; simulationRefused?: boolean };

let calls: string[] = [];
let scenario: Scenario = {};
let scenarioParams: unknown;

const printable = (value: unknown): string =>
  value === scenarioParams
    ? '<params>'
    : JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? `${item}n` : item));

for (const [name, service] of Object.entries(services)) {
  for (const method of DISPATCHED_METHODS) {
    if (typeof Reflect.get(service, method) !== 'function') continue;
    Reflect.set(service, method, async (...args: unknown[]) => {
      calls.push(`${name}.${method}(${args.map(printable).join(', ')})`);
      if (scenario.serviceFails) throw new Error(`${name}.${method} failed`);
      return `${name}.${method} result`;
    });
  }
}

// Bitcoin simulates under the ids the hub recorded for it.
Reflect.set(sodax.hubProvider.publicClient, 'readContract', async ({ functionName }: { functionName: string }) => {
  calls.push(`hub.${functionName}`);
  return functionName === 'assetInfo' ? [322n, '0x01'] : '0x02';
});

// `simulateRecvMessage` reads a revert with 'Simulation completed' as success.
Reflect.set(sodax.hubProvider.publicClient, 'call', async ({ to, data }: { to: string; data: `0x${string}` }) => {
  calls.push(`hub.simulate(${to}, calldata ${keccak256(data)})`);
  throw new Error(scenario.simulationRefused ? 'execution reverted' : 'Simulation completed');
});

/** Every scenario passes the same loose values to every chain key, as an untyped caller would. */
const untyped = (value: unknown): never => value as never;
const chainKeyOf = (chainKey: string): SpokeChainKey => untyped(chainKey);

const sampleAddress = (chainKey: string): string => {
  if (chainKey === UNKNOWN_CHAIN_KEY) return HUB_WALLET;
  const chainType = getChainType(chainKeyOf(chainKey));
  const row = parity.addresses.find(
    candidate => getChainType(chainKeyOf(candidate.chainKey)) === chainType && 'result' in candidate.encodeAddress,
  );
  if (!row) throw new Error(`no sample address for ${chainKey}`);
  return row.address;
};

const sampleToken = (chainKey: string): string =>
  chainKey === UNKNOWN_CHAIN_KEY ? HUB_WALLET : spokeChainConfig[chainKeyOf(chainKey)].nativeToken;

function operations(chainKey: string): Record<string, { params: object; run: () => unknown } & Scenario> {
  const srcAddress = sampleAddress(chainKey);
  const token = sampleToken(chainKey);
  const walletProvider = { wallet: 'double' };
  const tx = { from: srcAddress, to: srcAddress, value: 1n, data: '0x' };
  const read = { srcChainKey: chainKey, srcAddress, token };
  const deposit = { srcChainKey: chainKey, srcAddress, to: HUB_WALLET, token, amount: 1_000n, data: '0x' };
  const message = { srcChainKey: chainKey, srcAddress, dstChainKey: 'sonic', dstAddress: HUB_WALLET, payload: '0x01' };
  const receipt = { chainKey, txHash: '0xabc' };

  const on =
    (run: (params: never) => unknown) =>
    (params: object, flags: Scenario = {}) => ({ params, run: () => run(untyped(params)), ...flags });
  const estimateGas = on(params => spoke.estimateGas(params));
  const getDeposit = on(params => spoke.getDeposit(params));
  const getWalletBalance = on(params => spoke.getWalletBalance(params));
  const getWalletBalances = on(params => spoke.getWalletBalances(params));
  const runDeposit = on(params => spoke.deposit(params));
  const sendMessage = on(params => spoke.sendMessage(params));
  const waitForTxReceipt = on(params => spoke.waitForTxReceipt(params));

  return {
    getSpokeService: on(() => {
      const service = spoke.getSpokeService(chainKeyOf(chainKey));
      return Object.keys(services).find(name => services[name] === service) ?? 'unknown service';
    })({}),
    estimateGas: estimateGas({ chainKey, tx }),
    'estimateGas, service fails': estimateGas({ chainKey, tx }, { serviceFails: true }),
    getDeposit: getDeposit(read),
    'getDeposit, service fails': getDeposit(read, { serviceFails: true }),
    getWalletBalance: getWalletBalance({ ...read, token: { address: token } }),
    'getWalletBalance, service fails': getWalletBalance({ ...read, token: { address: token } }, { serviceFails: true }),
    getWalletBalances: getWalletBalances({ ...read, tokens: [{ address: token }] }),
    'getWalletBalances, service fails': getWalletBalances(
      { ...read, tokens: [{ address: token }] },
      { serviceFails: true },
    ),
    'deposit raw': runDeposit({ ...deposit, raw: true }),
    'deposit signed': runDeposit({ ...deposit, raw: false, walletProvider }),
    'deposit raw, skipSimulation': runDeposit({ ...deposit, raw: true, skipSimulation: true }),
    'deposit raw, simulation refused': runDeposit({ ...deposit, raw: true }, { simulationRefused: true }),
    'deposit raw, service fails': runDeposit({ ...deposit, raw: true }, { serviceFails: true }),
    'sendMessage raw': sendMessage({ ...message, raw: true }),
    'sendMessage signed': sendMessage({ ...message, raw: false, walletProvider }),
    'sendMessage raw, skipSimulation': sendMessage({ ...message, raw: true, skipSimulation: true }),
    'sendMessage raw, simulation refused': sendMessage({ ...message, raw: true }, { simulationRefused: true }),
    'sendMessage raw, service fails': sendMessage({ ...message, raw: true }, { serviceFails: true }),
    waitForTxReceipt: waitForTxReceipt(receipt),
    'waitForTxReceipt, own polling': waitForTxReceipt({ ...receipt, pollingIntervalMs: 7, maxTimeoutMs: 70 }),
    'waitForTxReceipt, service fails': waitForTxReceipt(receipt, { serviceFails: true }),
    getMpcRelayDeposit: on(() => spoke.getMpcRelayDeposit(chainKeyOf(chainKey), '0xabc'))({}),
    submitMpcDeposit: on(params => spoke.submitMpcDeposit(params))({ chainKey, txHash: '0xabc' }),
    getMpcRelayWithdrawal: on(params => spoke.getMpcRelayWithdrawal(params))({ chainKey, trackingId: 'tracking-1' }),
  };
}

// V8 words a TypeError differently between versions, so only its kind is pinned.
const describeError = (error: unknown): string =>
  error instanceof TypeError ? 'TypeError' : error instanceof Error ? `Error: ${error.message}` : printable(error);

function describeOutcome(outcome: unknown): string {
  if (typeof outcome === 'object' && outcome !== null && 'ok' in outcome) {
    if (outcome.ok === true && 'value' in outcome) return `ok ${printable(outcome.value)}`;
    if ('error' in outcome) return `error ${describeError(outcome.error)}`;
  }
  return `returns ${printable(outcome)}`;
}

async function record(): Promise<Record<string, Record<string, { calls: string[]; outcome: string }>>> {
  const trace: Record<string, Record<string, { calls: string[]; outcome: string }>> = {};
  for (const chainKey of [...CHAIN_KEYS, UNKNOWN_CHAIN_KEY]) {
    const byOperation: Record<string, { calls: string[]; outcome: string }> = {};
    for (const [name, { params, run, ...flags }] of Object.entries(operations(chainKey))) {
      calls = [];
      scenario = flags;
      scenarioParams = params;
      let outcome: string;
      try {
        outcome = describeOutcome(await run());
      } catch (error) {
        outcome = `throws ${describeError(error)}`;
      }
      byOperation[name] = { calls, outcome };
    }
    trace[chainKey] = byOperation;
  }
  return trace;
}

describe('SpokeService picks the chain service for a chain key', () => {
  it('calls the same service with the same arguments and returns the same result as recorded', async () => {
    const trace = await record();
    if (process.env.RECORD_DISPATCH_FIXTURE) writeFileSync(FIXTURE_PATH, `${JSON.stringify(trace, null, 2)}\n`);
    else expect(trace).toEqual(recorded);
  });

  it('covers every chain key', () => {
    const keys: readonly SpokeChainKey[] = CHAIN_KEYS;
    expect(Object.keys(recorded)).toEqual([...keys, UNKNOWN_CHAIN_KEY]);
  });
});
