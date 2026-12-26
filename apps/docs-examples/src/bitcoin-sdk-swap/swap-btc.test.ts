import { readFileSync } from 'node:fs';
import { ChainKeys, DETAILED_STATUS_NOT_DELIVERED, Sodax, SodaxError, SolverIntentStatusCode } from '@sodax/sdk';
import { readSignedBitcoinTx } from '@sodax/sdk/chains/bitcoin';
import { chains, features } from '@sodax/sdk/all';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSwapState, type SavedSwap, sendBtc, signBtc, submitSwap } from './swap-btc.js';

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

const ESPLORA = 'https://esplora.example/api';

function setup() {
  const bitcoin = chains.bitcoin.with({ [ChainKeys.BITCOIN_MPC_MAINNET]: { rpcUrl: ESPLORA } });
  const sodax = new Sodax({ chains: { ...chains, bitcoin }, features });
  const walletProvider = new BitcoinWalletProvider({
    type: 'PRIVATE_KEY',
    privateKey: `0x${'01'.repeat(32)}`, // throwaway key, never funded
    network: 'MAINNET',
  });
  vi.spyOn(sodax.swaps, 'getSupportedSwapTokensByChainId').mockImplementation(
    chain => [chain === ChainKeys.BITCOIN_MPC_MAINNET ? btc : usdc] as never,
  );
  vi.spyOn(sodax.swaps, 'getSwapDeadline').mockResolvedValue({ ok: true, value: intent.deadline });
  const create = vi.spyOn(sodax.swaps, 'createIntent').mockResolvedValue({
    ok: true,
    value: { tx: { psbt: PSBT }, intent, relayData: { address: '0x', payload: '0xbeef' } },
  } as never);
  const notice = vi.spyOn(sodax.spoke, 'submitMpcDeposit').mockResolvedValue({ ok: true, value: undefined });

  // One store for all tabs. It round-trips through JSON, as localStorage does.
  let entry: string | undefined;
  const store = {
    load: (): SavedSwap | undefined => (entry ? JSON.parse(entry) : undefined),
    save: vi.fn((swap: SavedSwap) => {
      entry = JSON.stringify(swap);
    }),
    clear: (txHash: string) => {
      if (store.load()?.submission.txHash === txHash) entry = undefined;
    },
  };
  const input = { sodax, walletProvider, amount: 100_000n, recipient: '0x01', quotedUsdc: 1_000n };
  return { sodax, input, store, create, notice };
}

/** Bitcoin and the swap server. `send` and `submit` answer a POST; Bitcoin remembers what it accepted. */
function mockServers({ lookup = 404, send = (): number => 200, submit = { success: true } } = {}) {
  const chain = new Set<string>();
  const sent: string[] = [];
  const submitted: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const body = String(init?.body ?? '');
    const path = String(url).replace(ESPLORA, '');
    if (path.endsWith('/submit-tx')) {
      submitted.push(body);
      return new Response(JSON.stringify({ data: { status: 'inserted', message: 'not accepted' }, ...submit }));
    }
    const id = path.match(/^\/tx\/([0-9a-f]{64})$/)?.[1];
    if (id) return new Response('', { status: chain.has(id) ? 200 : lookup });
    if (path !== '/tx' || init?.method !== 'POST') throw new Error(`Unexpected request to ${url}`);
    sent.push(body);
    const status = send();
    if (status === 200) chain.add((await readSignedBitcoinTx(body)).txHash);
    return new Response('', { status });
  });
  return { sent, submitted };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('signBtc', () => {
  it('saves the signed payment and sends nothing', async () => {
    const { input, store, create } = setup();
    const { sent } = mockServers();
    await signBtc(input, store);
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      raw: true,
      params: { minOutputAmount: 980n, allowPartialFill: false },
      extras: { srcPublicKey: await input.walletProvider.getPublicKey() },
    });
    const saved = store.load();
    expect(saved?.rawTx).toContain(OUTPUTS); // signed without a change
    expect(saved?.submission.txHash).toBe((await readSignedBitcoinTx(saved?.rawTx ?? '')).txHash);
    expect(sent).toEqual([]);
  });

  it('saves nothing when the user refuses', async () => {
    const { input, store } = setup();
    vi.spyOn(input.walletProvider, 'signTransaction').mockRejectedValue(new Error('refused'));
    await expect(signBtc(input, store)).rejects.toThrow('refused');
    expect(store.load()).toBeUndefined();
  });

  it('saves one swap when two tabs sign at once', async () => {
    const { input, store } = setup();
    const tabs = await Promise.allSettled([signBtc(input, store), signBtc(input, store)]);
    expect(tabs.map(tab => tab.status)).toEqual(['fulfilled', 'rejected']);
    expect(store.save).toHaveBeenCalledTimes(1);
  });
});

describe('sendBtc', () => {
  it('sends the saved payment once, however often it runs', async () => {
    const { sodax, input, store, notice } = setup();
    const { sent } = mockServers();
    await signBtc(input, store);
    const { txHash } = await sendBtc(sodax, store);
    await sendBtc(sodax, store);
    expect(sent).toEqual([store.load()?.rawTx]);
    expect(notice.mock.calls).toEqual([[{ chainKey: ChainKeys.BITCOIN_MPC_MAINNET, txHash }]]);
  });

  it('sends the same payment again after an unclear answer', async () => {
    const { sodax, input, store } = setup();
    const answers = [504, 200];
    const { sent } = mockServers({ send: () => answers.shift() ?? 500 });
    await signBtc(input, store);
    await expect(sendBtc(sodax, store)).rejects.toThrow('did not accept');
    await sendBtc(sodax, store);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
  });

  it('sends nothing while it cannot read the Bitcoin network', async () => {
    const { sodax, input, store } = setup();
    const { sent } = mockServers({ lookup: 500 });
    await signBtc(input, store);
    await expect(sendBtc(sodax, store)).rejects.toThrow('Cannot read');
    expect(sent).toEqual([]);
    expect(store.load()).toBeDefined();
  });

  it('drops a payment that is too old to send, but never one that was sent', async () => {
    const { sodax, input, store } = setup();
    const { sent } = mockServers();
    await signBtc(input, store);
    vi.useFakeTimers({ now: Date.now() + 3_700_000, toFake: ['Date'] });
    await expect(sendBtc(sodax, store)).rejects.toThrow('Too late to send');
    expect(store.load()).toBeUndefined();
    expect(sent).toEqual([]);

    vi.useRealTimers();
    await signBtc(input, store);
    await sendBtc(sodax, store);
    vi.useFakeTimers({ now: Date.now() + 3_700_000, toFake: ['Date'] });
    // The API lost sight of the payment, or does not answer.
    for (const lookup of [404, 429]) {
      const later = mockServers({ lookup });
      await expect(sendBtc(sodax, store)).resolves.toEqual(store.load()?.submission);
      expect(later.sent).toEqual([]);
    }
  });

  it('keeps a payment that may have been sent when it is too late to send it again', async () => {
    const { sodax, input, store } = setup();
    mockServers({ send: () => 504 });
    await signBtc(input, store);
    await expect(sendBtc(sodax, store)).rejects.toThrow('did not accept');
    vi.useFakeTimers({ now: Date.now() + 3_700_000, toFake: ['Date'] });
    const { sent } = mockServers({ lookup: 404 });
    await expect(sendBtc(sodax, store)).rejects.toThrow('may still arrive');
    expect(store.load()).toBeDefined();
    expect(sent).toEqual([]);
  });

  it('sees that another tab sent the payment during the lookup', async () => {
    const { sodax, input, store } = setup();
    mockServers({ lookup: 404 });
    await signBtc(input, store);
    const saved = store.load();
    if (!saved) throw new Error('nothing saved');
    vi.useFakeTimers({ now: Date.now() + 3_700_000, toFake: ['Date'] });
    const pending = sendBtc(sodax, store);
    store.save({ ...saved, tried: true });
    await expect(pending).rejects.toThrow('may still arrive');
    expect(store.load()).toBeDefined();
  });

  it('checks a sent payment again a day after the deadline, and still keeps it when Bitcoin lost sight of it', async () => {
    const { sodax, input, store } = setup();
    mockServers();
    await signBtc(input, store);
    await sendBtc(sodax, store);
    vi.useFakeTimers({ now: Date.now() + (7_200 + 86_400 + 60) * 1_000, toFake: ['Date'] });
    mockServers({ lookup: 200 });
    await sendBtc(sodax, store);
    expect(store.load()).toBeDefined();

    const { sent } = mockServers({ lookup: 404 });
    await expect(sendBtc(sodax, store)).rejects.toThrow('may still arrive');
    expect(store.load()).toBeDefined();
    expect(sent).toEqual([]);
  });

  it('does not send again when Bitcoin took the payment despite an unclear answer', async () => {
    const { sodax, input, store, notice } = setup();
    mockServers({ send: () => 504 });
    await signBtc(input, store);
    await expect(sendBtc(sodax, store)).rejects.toThrow('did not accept');
    expect(notice).not.toHaveBeenCalled();

    vi.useFakeTimers({ now: Date.now() + 3_700_000, toFake: ['Date'] }); // too late to send, but it was sent
    const { sent } = mockServers({ lookup: 200 });
    await sendBtc(sodax, store);
    expect(sent).toEqual([]);
    expect(notice).toHaveBeenCalledTimes(1);
    expect(store.load()?.sent).toBe(true);
  });

  it('leaves a newer swap from another tab alone', async () => {
    const { sodax, input, store } = setup();
    await signBtc(input, store);
    const saved = store.load();
    if (!saved) throw new Error('nothing saved');
    const newer = { ...saved, submission: { ...saved.submission, txHash: 'newer' } };
    mockServers({
      send: () => {
        store.save(newer);
        return 200;
      },
    });
    await expect(sendBtc(sodax, store)).resolves.toEqual(saved.submission);
    expect(store.load()).toEqual(newer);
  });
});

describe('submitSwap', () => {
  it('sends the saved intent with exact decimal amounts, and the same body on a repeat', async () => {
    const { sodax, input, store } = setup();
    const { submitted } = mockServers();
    await signBtc(input, store);
    const submission = await sendBtc(sodax, store);
    await submitSwap(sodax, submission);
    await submitSwap(sodax, submission);

    expect(submitted[1]).toBe(submitted[0]);
    const { feeAmount: _, ...sent } = intent;
    expect(JSON.parse(submitted[0] ?? '')).toEqual({
      txHash: submission.txHash,
      srcChainKey: ChainKeys.BITCOIN_MPC_MAINNET,
      walletAddress: await input.walletProvider.getWalletAddress(),
      relayData: '0xbeef',
      intent: {
        ...sent,
        intentId: '123456789012345678901',
        inputAmount: '100000',
        minOutputAmount: '980',
        deadline: String(intent.deadline),
        srcChain: '322',
        dstChain: '30',
      },
    });
  });

  it('throws when the server does not accept the swap', async () => {
    const { sodax, input, store } = setup();
    mockServers({ submit: { success: false } });
    await signBtc(input, store);
    await expect(submitSwap(sodax, await sendBtc(sodax, store))).rejects.toThrow('not accepted');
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

// The skills hold copies that `docs:sync-examples` does not fill, so compare them here.
describe('the skill recipes', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  /** One recipe is a single file, so leave out the imports and the constant that the files share. */
  const codeOf = (file: string) =>
    read(`./${file}`)
      .replace(/^(\/\/ #|import [^;]*;|const BITCOIN =).*\n/gm, '')
      .trim();
  const examples = ['swap-btc.ts', 'swap-to-btc.ts', 'finish-swap.ts'];
  it.each([
    ['sodax-sdk', 'bitcoin.md', examples],
    ['sodax-dapp-kit', 'bitcoin.md', [...examples, 'SwapBtcButton.tsx']],
  ])('%s shows this code', (skill, recipe, files) => {
    const text = read(`../../../../packages/skills/skills/${skill}/integration/knowledge/recipes/${recipe}`);
    for (const file of files) expect(text).toContain(codeOf(file));
  });
});
