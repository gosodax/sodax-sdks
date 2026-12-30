import {
  ChainKeys,
  DETAILED_STATUS_NOT_DELIVERED,
  type JsonSafe,
  readSignedBitcoinTx,
  type SavedBitcoinPayment,
  Sodax,
  SodaxError,
  SolverIntentStatusCode,
} from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type BtcSwapOrder, createBtcSwap, getSwapState, submitSwap } from './swap-btc.js';

type Payment = SavedBitcoinPayment<JsonSafe<BtcSwapOrder>>;

const OWN_SCRIPT = '16001479b000887626b294a914501a4cd226b58b235983';
/** 100,000 sats to the reserve, the memo, and 49,000 sats of change. */
const OUTPUTS = [
  '03a086010000000000160014deffeb5afbb74dd14d730e590aae432c9d51c682',
  `0000000000000000226a20${'ab'.repeat(32)}`,
  `68bf000000000000${OWN_SCRIPT}`,
].join('');
/** The unsigned payment, from one coin of 150,000 sats that belongs to the test key. */
const PSBT = Buffer.from(
  `70736274ff01009c0200000001${'11'.repeat(32)}0000000000ffffffff${OUTPUTS}000000000001011ff049020000000000${OWN_SCRIPT}00000000`,
  'hex',
).toString('base64');

const now = () => Math.floor(Date.now() / 1000);
const btc = { symbol: 'BTC', address: 'btc' };
const usdc = { symbol: 'USDC', address: '0xusdc' };
const intent = {
  intentId: 123_456_789_012_345_678_901n,
  creator: '0x152740b9dB0C232a2909d4BeE5Ee83F565785813',
  inputToken: '0xb66cB7D841272AF6BaA8b8119007EdEE35d2C24F',
  outputToken: '0x9Ee17486571917837210824b0d4CAdfe3B324D12',
  inputAmount: 100_000n,
  minOutputAmount: 980n,
  deadline: BigInt(now() + 7_200),
  allowPartialFill: false,
  srcChain: 322n,
  dstChain: 30n,
  srcAddress: '0x01',
  dstAddress: '0x02',
  solver: '0x0000000000000000000000000000000000000000',
  data: '0x',
  feeAmount: 5n,
};
const { feeAmount: _, ...sentIntent } = intent;

const ESPLORA = 'https://esplora.example/api';

function setup() {
  const sodax = new Sodax({ chains: { [ChainKeys.BITCOIN_MPC_MAINNET]: { rpcUrl: ESPLORA } } });
  const walletProvider = new BitcoinWalletProvider({
    type: 'PRIVATE_KEY',
    privateKey: `0x${'01'.repeat(32)}`, // throwaway key, never funded
    network: 'MAINNET',
  });
  vi.spyOn(sodax.swaps, 'getSupportedSwapTokensByChainId').mockImplementation(
    chain => [chain === ChainKeys.BITCOIN_MPC_MAINNET ? btc : usdc] as never,
  );
  const create = vi.spyOn(sodax.swaps, 'createIntent').mockResolvedValue({
    ok: true,
    value: { tx: { psbt: PSBT }, intent, relayData: { address: '0x', payload: '0xbeef' } },
  } as never);
  vi.spyOn(sodax.spoke.bitcoinMpc, 'submitDeposit').mockResolvedValue({ ok: true, value: undefined });

  // It round-trips through JSON, as localStorage does.
  let entry: string | undefined;
  const store = {
    load: (): Payment | undefined => (entry ? JSON.parse(entry) : undefined),
    save: (payment: Payment) => {
      entry = JSON.stringify(payment);
    },
    clear: (txHash: string) => {
      if (store.load()?.txHash === txHash) entry = undefined;
    },
  };
  const input = { sodax, walletProvider, amount: 100_000n, recipient: '0x01', quotedUsdc: 1_000n };
  const resume = () =>
    sodax.spoke.bitcoinMpc.resumePayment({
      store,
      submit: (order, txHash) => submitSwap(sodax, { ...order, txHash }),
    });
  return { sodax, input, store, create, resume };
}

/** What the API answers without a key. */
const NO_KEY = { message: 'Missing x-api-key', error: 'Unauthorized', statusCode: 401 };

/** Bitcoin and the swap server. `submit` answers a submitted swap; Bitcoin remembers what it accepted. */
function mockServers({ submit = { success: true }, hasKey = true } = {}) {
  const chain = new Set<string>();
  const sent: string[] = [];
  const submitted: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const body = String(init?.body ?? '');
    const path = String(url).replace(ESPLORA, '');
    if (path.endsWith('/swaps/deadline?offsetSeconds=7200')) {
      const answer = hasKey ? { deadline: String(intent.deadline) } : NO_KEY;
      return new Response(JSON.stringify(answer), { status: hasKey ? 200 : 401 });
    }
    if (path.endsWith('/submit-tx')) {
      submitted.push(body);
      return new Response(JSON.stringify({ data: { status: 'inserted', message: 'not accepted' }, ...submit }));
    }
    const txid = path.match(/^\/tx\/([0-9a-f]{64})$/)?.[1];
    if (txid) return new Response(JSON.stringify({ txid }), { status: chain.has(txid) ? 200 : 404 });
    if (path !== '/tx' || init?.method !== 'POST') throw new Error(`Unexpected request to ${url}`);
    sent.push(body);
    const { txHash } = readSignedBitcoinTx(body, PSBT);
    chain.add(txHash);
    return new Response(txHash);
  });
  return { sent, submitted };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createBtcSwap', () => {
  it('builds a 2-hour swap with 2% slippage, and sends nothing', async () => {
    const { input, create } = setup();
    const { sent } = mockServers();
    const swap = await createBtcSwap(input);
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      raw: true,
      params: { minOutputAmount: 980n, allowPartialFill: false, deadline: intent.deadline },
      extras: { srcPublicKey: await input.walletProvider.getPublicKey() },
    });
    expect(swap).toMatchObject({ psbt: PSBT, amount: 100_000n, deadline: intent.deadline });
    expect(sent).toEqual([]);
  });

  it('stops without an API key before there is anything to sign', async () => {
    const { input, create } = setup();
    mockServers({ hasKey: false });
    await expect(createBtcSwap(input)).rejects.toThrow('getDeadline responded with 401');
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses a swap while BTC is not listed', async () => {
    const { sodax, input } = setup();
    vi.spyOn(sodax.swaps, 'getSupportedSwapTokensByChainId').mockReturnValue([]);
    await expect(createBtcSwap(input)).rejects.toThrow('not in the swap list');
  });
});

describe('paying for the swap', () => {
  it('saves the signed payment, sends it once, and submits it with exact amounts on every run', async () => {
    const { input, store, resume } = setup();
    const { sent, submitted } = mockServers();
    const { sodax } = input;
    const signed = await sodax.spoke.bitcoinMpc.signPayment({ ...(await createBtcSwap(input)), store });
    expect(signed.ok).toBe(true);
    const saved = store.load();
    expect(saved?.rawTx).toContain(OUTPUTS); // signed without a change
    expect(sent).toEqual([]);

    expect((await resume()).ok).toBe(true);
    expect((await resume()).ok).toBe(true);
    expect(sent).toEqual([saved?.rawTx]);
    expect(submitted[1]).toBe(submitted[0]);
    expect(JSON.parse(submitted[0] ?? '')).toEqual({
      txHash: saved?.txHash,
      srcChainKey: ChainKeys.BITCOIN_MPC_MAINNET,
      walletAddress: await input.walletProvider.getWalletAddress(),
      relayData: '0xbeef',
      intent: {
        ...sentIntent,
        intentId: '123456789012345678901',
        inputAmount: '100000',
        minOutputAmount: '980',
        deadline: String(intent.deadline),
        srcChain: '322',
        dstChain: '30',
      },
    });
  });

  it('keeps the payment when the server does not accept the swap', async () => {
    const { input, store, resume } = setup();
    mockServers({ submit: { success: false } });
    await input.sodax.spoke.bitcoinMpc.signPayment({ ...(await createBtcSwap(input)), store });
    await expect(resume()).resolves.toMatchObject({ ok: false, error: new Error('not accepted') });
    expect(store.load()?.sent).toBe(true);
  });
});

describe('getSwapState', () => {
  const solver = (status: SolverIntentStatusCode) => ({ ok: true, value: { source: 'solver', data: { status } } });
  const failed = (context: { reason?: string }) => ({
    ok: false,
    error: new SodaxError('LOOKUP_FAILED', 'x', { feature: 'swap', context }),
  });
  it.each([
    ['solved', 'the solver paid out', solver(SolverIntentStatusCode.SOLVED)],
    ['failed', 'the swap was refunded', solver(SolverIntentStatusCode.FAILED)],
    ['pending', 'the solver works on it', solver(SolverIntentStatusCode.STARTED_NOT_FINISHED)],
    ['pending', 'the status cannot be read', failed({})],
    ['stopped', 'the BTC never reached SODAX', failed({ reason: DETAILED_STATUS_NOT_DELIVERED })],
    ['stopped', 'the solver never heard of it', solver(SolverIntentStatusCode.NOT_FOUND)],
  ])('is %s when %s', async (state, _label, status) => {
    const { sodax } = setup();
    vi.spyOn(sodax.swaps, 'getDetailedStatus').mockResolvedValue(status as never);
    await expect(getSwapState(sodax, 'ab')).resolves.toBe(state);
  });
});
