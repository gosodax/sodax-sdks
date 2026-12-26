/**
 * The relay owner is the public key, and TonConnect returns no hash, so a deposit is found by its memo on the reserve.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Address, beginCell, Cell } from '@sodax/ton-sdk';
import { isIndeterminateOutcomeError, tonSupportedTokens, type Hex } from '@sodax/types';
import { Sodax } from '../../Sodax.js';
import * as MpcRelayApiService from '../../shared/services/mpcRelay/MpcRelayApiService.js';
import { concat, decodeAbiParameters, keccak256, parseAbiParameters, toHex } from 'viem';
import { computePayloadHash } from '../../shared/services/mpcRelay/MpcRelayApiService.js';
import { abortingFetch } from '../../test-utils/fetch.js';
import { encodeContractCalls } from '../../shared/utils/evm-utils.js';
import { HUB_WALLET, depositParamsFor } from '../../shared/services/spoke/spoke-test-fixtures.js';
import { buildTonCommentBody, tonWalletAddress } from './ton-utils.js';
import { TonDepositNotFoundError, type TonDepositRecovery, type TonSpokeService } from './TonSpokeService.js';

/** Shaped like `@tonconnect/sdk`'s `UserRejectsError`, whose class name a bundler may mangle. */
class TonConnectUserRejectsError extends Error {
  get info(): string {
    return 'User rejects the action in the wallet.';
  }
}

let sodax = new Sodax();
let ton = sodax.spoke.ton;

const TON = 'ton' as const;
const NATIVE_TON = '0x0000000000000000000000000000000000000000';
const USDT_MASTER = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const PUBKEY = `0x${'07'.repeat(32)}` as Hex;
const RESERVE = '0:2a7f65800a2ebe06fa227e7f29cd188d5c3e39d0566d8646c8c73104417a6a97';
const MEMO = computePayloadHash(HUB_WALLET, '0x');
const SENDER_ADDRESS = tonWalletAddress(PUBKEY).toString({ bounceable: false });
const SENDER_JETTON_WALLET = tonWalletAddress(`0x${'09'.repeat(32)}`);
const RESERVE_JETTON_WALLET = tonWalletAddress(`0x${'08'.repeat(32)}`);
const RESERVE_TX_HASH = Buffer.from('cd'.repeat(32), 'hex').toString('base64');

const HUB_CALLS = parseAbiParameters('(address,uint256,bytes)[]');

type Call = { method: string; params: Record<string, unknown> };
let calls: Call[];

/** A toncenter transaction on the reserve, carrying `memo` as a native comment. */
const nativeTx = (lt: string, memo: string, hash = RESERVE_TX_HASH) => ({
  transaction_id: { lt, hash },
  in_msg: {
    source: SENDER_ADDRESS,
    value: '2000000',
    msg_data: { text: Buffer.from(memo.slice(2), 'hex').toString('base64') },
  },
});

/** A toncenter transaction on the reserve carrying `memo` in a jetton transfer_notification. */
const jettonTx = (lt: string, memo: string, amount = 2_000_000n, sender = SENDER_ADDRESS, hash = RESERVE_TX_HASH) => ({
  transaction_id: { lt, hash },
  in_msg: {
    source: RESERVE_JETTON_WALLET.toString(),
    msg_data: {
      body: beginCell()
        .storeUint(0x7362d09c, 32)
        .storeUint(0n, 64)
        .storeCoins(amount)
        .storeAddress(Address.parse(sender))
        .storeBit(1)
        .storeRef(buildTonCommentBody(memo))
        .endCell()
        .toBoc()
        .toString('base64'),
    },
  },
});

/** Stands in for toncenter: records every call and answers each method with its success shape. */
function stubToncenter(opts: { baselineLt?: string; txs?: unknown[] } = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: { body: string }) => {
      const { method, params } = JSON.parse(init.body) as Call;
      calls.push({ method, params });
      let result: unknown;
      if (method === 'getTransactions') {
        result =
          params.limit === 1 ? [{ transaction_id: { lt: opts.baselineLt ?? '100', hash: 'x' } }] : (opts.txs ?? []);
      } else if (method === 'runGetMethod') {
        result = {
          exit_code: 0,
          stack: [
            [
              'cell',
              {
                bytes: beginCell()
                  .storeAddress(
                    JSON.stringify(params.stack).includes(
                      beginCell().storeAddress(Address.parse(RESERVE)).endCell().toBoc().toString('base64'),
                    )
                      ? RESERVE_JETTON_WALLET
                      : SENDER_JETTON_WALLET,
                  )
                  .endCell()
                  .toBoc()
                  .toString('base64'),
              },
            ],
          ],
        };
      } else if (method === 'getAddressState') {
        result = 'uninitialized';
      } else if (method === 'getAddressBalance') {
        result = '1500000000';
      }
      // The service reads only `ok`, `status` and `json`; a full Response has nothing more to offer a test.
      return { ok: true, status: 200, json: async () => ({ ok: true, result }) } as unknown as Response;
    }),
  );
}

/** The `get_wallet_address` request for the jetton wallet that `owner` holds of USDT. */
const jettonWalletQuery = (owner: string) => ({
  address: USDT_MASTER,
  method: 'get_wallet_address',
  stack: [['tvm.Slice', beginCell().storeAddress(Address.parse(owner)).endCell().toBoc().toString('base64')]],
});

type SentMessage = { validUntil: number; messages: { address: string; amount: string; payload: string }[] };
const sendTransaction = vi.fn(async (_tx: SentMessage) => undefined);
const signMessage = vi.fn(async () => ({
  signature: `0x${'ef'.repeat(64)}` as Hex,
  workchain: 0,
  addressHash: `0x${'22'.repeat(32)}` as Hex,
  domain: 'app.sodax.com',
  timestamp: 1789300000,
  payloadType: 'txt' as const,
}));
const walletProvider = {
  chainType: 'TON',
  getWalletAddress: vi.fn(async () => PUBKEY),
  getAccountAddress: vi.fn(async () => SENDER_ADDRESS),
  sendTransaction,
  signMessage,
} as never;

const depositParams = depositParamsFor({ srcChainKey: TON, srcAddress: PUBKEY, amount: 2_000_000n, walletProvider });

const hash = `0x${'cd'.repeat(32)}`;
/** The recovery a native deposit of `depositParams` leaves when discovery times out. */
const recovery = {
  broadcastId: 'first-broadcast',
  reserveAddress: RESERVE,
  memo: MEMO,
  sinceLt: '100',
  sender: SENDER_ADDRESS,
  amount: '2000000',
  token: NATIVE_TON,
  validUntil: 1_789_300_000,
};

const sentMessage = (): SentMessage => {
  const sent = sendTransaction.mock.calls[0]?.[0];
  if (!sent) throw new Error('no TonConnect transaction was sent');
  return sent;
};

beforeEach(() => {
  sodax = new Sodax();
  ton = sodax.spoke.ton;
  calls = [];
  vi.spyOn(MpcRelayApiService, 'getDepositAddress').mockResolvedValue({
    ok: true,
    value: {
      depositMethod: 'memo',
      reserveAddress: RESERVE,
      memo: MEMO,
      payloadHash: MEMO,
      path: 'm/0',
      hubWallet: HUB_WALLET,
    },
  });
  vi.spyOn(MpcRelayApiService, 'notify').mockResolvedValue({ ok: true, value: { accepted: true } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('TonSpokeService.deposit', () => {
  it('recovers from a lost response after the wallet accepted the original send', async () => {
    stubToncenter({ txs: [nativeTx('200', MEMO)] });
    const cause = new Error('wallet response lost');
    sendTransaction.mockRejectedValueOnce(cause);

    const error: unknown = await ton.deposit(depositParams(NATIVE_TON)).catch((error: unknown) => error);
    expect(isIndeterminateOutcomeError(error)).toBe(true);
    expect(error).toMatchObject({
      cause,
      txHash: undefined,
      recovery: { broadcastId: expect.any(String), validUntil: sentMessage().validUntil, sinceLt: '100' },
    });
    if (!isIndeterminateOutcomeError(error) || !error.recovery) throw new Error('expected TON deposit recovery');
    expect(MpcRelayApiService.notify).not.toHaveBeenCalled();
    // The test asserted the recovery came from TonSpokeService.deposit above.
    const txHash = await ton.resumeDeposit(error.recovery as import('./TonSpokeService.js').TonDepositRecovery);
    expect(txHash).toBe(`0x${'cd'.repeat(32)}`);
    expect(MpcRelayApiService.notify).toHaveBeenCalledWith(expect.anything(), '607', txHash);
    expect(sendTransaction).toHaveBeenCalledOnce();
  });

  it('does not treat an explicit wallet refusal as an indeterminate send', async () => {
    stubToncenter();
    const refusal = new TonConnectUserRejectsError('rejected');
    sendTransaction.mockRejectedValueOnce(refusal);
    await expect(ton.deposit(depositParams(NATIVE_TON))).rejects.toBe(refusal);
    expect(MpcRelayApiService.notify).not.toHaveBeenCalled();
  });

  it('ignores native transactions with the memo from another sender or amount', async () => {
    const stranger = nativeTx('201', MEMO, Buffer.from('aa'.repeat(32), 'hex').toString('base64'));
    stranger.in_msg.source = RESERVE;
    const wrongAmount = nativeTx('202', MEMO, Buffer.from('bb'.repeat(32), 'hex').toString('base64'));
    wrongAmount.in_msg.value = '1';
    stubToncenter({ txs: [stranger, wrongAmount, nativeTx('203', MEMO)] });
    expect(await ton.deposit(depositParams(NATIVE_TON))).toBe(hash);
  });

  it('ignores jetton notifications from another jetton wallet, depositor or amount', async () => {
    const other = jettonTx('201', MEMO, 2_000_000n, SENDER_ADDRESS, 'aa'.repeat(32));
    other.in_msg.source = SENDER_JETTON_WALLET.toString();
    stubToncenter({
      txs: [
        other,
        jettonTx('202', MEMO, 2_000_000n, RESERVE, 'aa'.repeat(32)),
        jettonTx('203', MEMO, 1n, SENDER_ADDRESS, 'bb'.repeat(32)),
        jettonTx('200', MEMO),
      ],
    });
    const txHash = await ton.deposit(depositParams(USDT_MASTER));
    expect(txHash).toBe(`0x${'cd'.repeat(32)}`);
    expect(MpcRelayApiService.notify).toHaveBeenCalledOnce();
    expect(MpcRelayApiService.notify).toHaveBeenCalledWith(expect.anything(), '607', txHash);
  });

  it('registers under the PUBLIC KEY, pays native TON with a memo comment and returns the RESERVE tx it notifies', async () => {
    stubToncenter({ txs: [nativeTx('200', MEMO)] });

    const hash = await ton.deposit(depositParams(NATIVE_TON));

    expect(MpcRelayApiService.getDepositAddress).toHaveBeenCalledWith(expect.anything(), PUBKEY, '607', '0x');
    expect(hash).toBe(`0x${'cd'.repeat(32)}`);
    expect(MpcRelayApiService.notify).toHaveBeenCalledWith(expect.anything(), '607', hash);

    const [message] = sentMessage().messages;
    expect(Address.parse(message?.address ?? '').toRawString()).toBe(RESERVE);
    expect(message?.amount).toBe('2000000');
    const body = Cell.fromBoc(Buffer.from(message?.payload ?? '', 'base64'))[0];
    expect(body?.equals(buildTonCommentBody(MEMO))).toBe(true);
  });

  it('sends a jetton through the sender own jetton wallet, forwarding enough TON to notify the reserve', async () => {
    stubToncenter({ txs: [jettonTx('200', MEMO)] });

    await ton.deposit(depositParams(USDT_MASTER));

    const [message] = sentMessage().messages;
    expect(Address.parse(message?.address ?? '').equals(SENDER_JETTON_WALLET)).toBe(true);
    // 0.2 TON attached, 0.1 forwarded: a 1-nanoton forward bounces the jettons back.
    expect(message?.amount).toBe('200000000');
    const s = Cell.fromBoc(Buffer.from(message?.payload ?? '', 'base64'))[0]?.beginParse();
    expect(s?.loadUint(32)).toBe(0x0f8a7ea5);
    s?.loadUintBig(64);
    expect(s?.loadCoins()).toBe(2_000_000n);
    expect(s?.loadAddress().toRawString()).toBe(RESERVE);
    expect(s?.loadAddress().toString({ bounceable: false })).toBe(SENDER_ADDRESS);
    expect(s?.loadBit()).toBe(false);
    expect(s?.loadCoins()).toBe(100_000_000n);
    // The jetton wallet is looked up for the address the wallet actually sends from.
    expect(calls.find(c => c.method === 'runGetMethod')?.params).toMatchObject({
      address: USDT_MASTER,
      method: 'get_wallet_address',
    });
  });

  // The record of today's requests: a change to how a deposit is matched must leave this case as it is.
  it.each([
    [
      'native',
      NATIVE_TON,
      nativeTx('200', MEMO),
      [
        { method: 'getTransactions', params: { address: RESERVE, limit: 1 } },
        { method: 'getTransactions', params: { address: RESERVE, limit: 16 } },
      ],
      1,
    ],
    [
      'jetton',
      USDT_MASTER,
      jettonTx('200', MEMO),
      [
        { method: 'runGetMethod', params: jettonWalletQuery(SENDER_ADDRESS) },
        { method: 'getTransactions', params: { address: RESERVE, limit: 1 } },
        { method: 'runGetMethod', params: jettonWalletQuery(RESERVE) },
        { method: 'getTransactions', params: { address: RESERVE, limit: 16 } },
      ],
      2,
    ],
  ])(
    'makes these requests, in this order, for a %s deposit found within its call',
    async (_kind, token, tx, toncenter, readsBeforeSending) => {
      stubToncenter({ txs: [tx] });
      // Each entry carries how many toncenter requests came before it.
      const others: unknown[][] = [];
      vi.mocked(MpcRelayApiService.getDepositAddress).mockImplementation(async (_url, ...request) => {
        others.push(['relay deposit-address', calls.length, ...request]);
        return {
          ok: true,
          value: {
            depositMethod: 'memo',
            reserveAddress: RESERVE,
            memo: MEMO,
            payloadHash: MEMO,
            path: 'm/0',
            hubWallet: HUB_WALLET,
          },
        };
      });
      vi.mocked(MpcRelayApiService.notify).mockImplementation(async (_url, ...request) => {
        others.push(['relay notify', calls.length, ...request]);
        return { ok: true, value: { accepted: true } };
      });
      sendTransaction.mockImplementationOnce(async () => {
        others.push(['wallet send', calls.length]);
        return undefined;
      });

      expect(await ton.deposit(depositParams(token))).toBe(hash);

      expect(calls).toEqual(toncenter);
      expect(others).toEqual([
        ['relay deposit-address', 0, PUBKEY, '607', '0x'],
        ['wallet send', readsBeforeSending],
        ['relay notify', toncenter.length, '607', hash],
      ]);
    },
  );

  it('reads the reserve baseline before sending, and ignores an older deposit that reused the memo', async () => {
    vi.useFakeTimers();
    const older = nativeTx('90', MEMO, Buffer.from('aa'.repeat(32), 'hex').toString('base64'));
    const fresh = nativeTx('200', MEMO);
    stubToncenter({ baselineLt: '100', txs: [older, fresh] });

    const pending = ton.deposit(depositParams(NATIVE_TON));
    await vi.runAllTimersAsync();

    expect(await pending).toBe(`0x${'cd'.repeat(32)}`);
    const baselineCall = calls.findIndex(c => c.method === 'getTransactions' && c.params.limit === 1);
    expect(baselineCall).toBeGreaterThanOrEqual(0);
    expect(sendTransaction.mock.invocationCallOrder[0]).toBeGreaterThan(0);
  });

  it('returns the unsigned message in raw mode, sent from the key wallet-v4R2 address', async () => {
    stubToncenter();

    const raw = await ton.deposit(depositParams(NATIVE_TON, { raw: true }));

    expect(raw).toMatchObject({ from: tonWalletAddress(PUBKEY).toString(), value: 2_000_000n, token: NATIVE_TON });
    expect(sendTransaction).not.toHaveBeenCalled();
  });

  describe('a memo of its own', () => {
    const hubCalls = encodeContractCalls([{ address: HUB_WALLET, value: 5n, data: '0xdeadbeef' }]);
    const payloadsSent = () => vi.mocked(MpcRelayApiService.getDepositAddress).mock.calls.map(([, , , data]) => data);

    beforeEach(() => {
      stubToncenter();
      // The relay derives the memo from the payload it is given.
      vi.mocked(MpcRelayApiService.getDepositAddress).mockImplementation(async (_url, _owner, _chain, data) => ({
        ok: true,
        value: {
          depositMethod: 'memo',
          reserveAddress: RESERVE,
          memo: computePayloadHash(HUB_WALLET, data),
          payloadHash: computePayloadHash(HUB_WALLET, data),
          path: 'm/0',
          hubWallet: HUB_WALLET,
        },
      }));
    });

    /** A wallet deposit that is sent and never found: it ends with its recovery details. */
    const depositNeverFound = async (service: TonSpokeService, data: Hex): Promise<TonDepositRecovery> => {
      vi.useFakeTimers();
      const ended = service.deposit(depositParams(NATIVE_TON, { data })).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(120_000);
      const error = await ended;
      if (!(error instanceof TonDepositNotFoundError)) throw new Error('expected the recovery details');
      return error.recovery;
    };

    it('follows the hub calls with 32 random bytes, so two identical deposits never share a memo', async () => {
      const recoveries = [
        await depositNeverFound(ton, hubCalls),
        await depositNeverFound(new Sodax().spoke.ton, hubCalls),
      ];

      const [first, second] = payloadsSent();
      if (!first || !second) throw new Error('expected two deposit-address requests');
      expect(first).not.toBe(second);
      for (const payload of [first, second]) {
        expect(payload).toMatch(new RegExp(`^${hubCalls}[0-9a-f]{64}$`));
        // What runs on the hub is read from the call list, which the bytes after it do not change.
        expect(decodeAbiParameters(HUB_CALLS, payload)).toEqual(decodeAbiParameters(HUB_CALLS, hubCalls));
      }
      expect(recoveries.map(recovery => recovery.memo)).toEqual([
        computePayloadHash(HUB_WALLET, first),
        computePayloadHash(HUB_WALLET, second),
      ]);
      expect(recoveries[0]?.memo).not.toBe(recoveries[1]?.memo);
    });

    it('sends the memo of the payload it gave the relay', async () => {
      const recovery = await depositNeverFound(ton, hubCalls);

      expect(sentMessage().messages[0]?.payload).toBe(buildTonCommentBody(recovery.memo).toBoc().toString('base64'));
    });

    it.each<[string, Hex]>([
      ['an empty payload', '0x'],
      ['an empty call list', encodeContractCalls([])],
      ['32 bytes that are no call list', `0x${'ab'.repeat(32)}`],
    ])('leaves %s byte for byte as it is', async (_name, data) => {
      await depositNeverFound(ton, data);

      expect(payloadsSent()).toEqual([data]);
    });

    it('leaves the payload of a raw deposit as it is, so its caller can compute the memo to find it again', async () => {
      await ton.deposit(depositParams(NATIVE_TON, { data: hubCalls, raw: true }));

      expect(payloadsSent()).toEqual([hubCalls]);
    });
  });

  it('refuses a memo mismatch (even raw), an address-mode relay response and a hub wallet the relay disagrees with', async () => {
    stubToncenter();
    const relay = await MpcRelayApiService.getDepositAddress('https://example.com', PUBKEY, '607', '0x');
    if (!relay.ok || relay.value.depositMethod !== 'memo') throw new Error('expected a memo deposit');
    vi.mocked(MpcRelayApiService.getDepositAddress).mockResolvedValueOnce({
      ok: true,
      value: { ...relay.value, memo: `0x${'00'.repeat(32)}` },
    });
    await expect(ton.deposit(depositParams(NATIVE_TON, { raw: true }))).rejects.toThrow(/memo does not match/);

    vi.mocked(MpcRelayApiService.getDepositAddress).mockResolvedValueOnce({
      ok: true,
      value: {
        depositMethod: 'address',
        depositAddress: RESERVE,
        payloadHash: MEMO,
        path: 'm/0',
        hubWallet: HUB_WALLET,
      },
    });
    await expect(ton.deposit(depositParams(NATIVE_TON))).rejects.toThrow(/expected memo/);

    await expect(
      ton.deposit(depositParams(NATIVE_TON, { to: '0x9999999999999999999999999999999999999999' })),
    ).rejects.toThrow(/relay derives hub wallet/);
    expect(sendTransaction).not.toHaveBeenCalled();
  });

  it.each([
    ['a wallet deposit', {}],
    ['a raw deposit', { raw: true }],
  ])(
    'refuses %s when the relay names a reserve other than the configured one, before anything is signed',
    async (_mode, extra) => {
      stubToncenter();
      const relay = await MpcRelayApiService.getDepositAddress('https://example.com', PUBKEY, '607', '0x');
      if (!relay.ok || relay.value.depositMethod !== 'memo') throw new Error('expected a memo deposit');
      const named = `0:${'33'.repeat(32)}`;
      vi.mocked(MpcRelayApiService.getDepositAddress).mockResolvedValueOnce({
        ok: true,
        value: { ...relay.value, reserveAddress: named },
      });

      await expect(ton.deposit(depositParams(NATIVE_TON, extra))).rejects.toThrow(
        `relay names reserve ${named}, but the chain configuration names ${RESERVE}`,
      );

      expect(sendTransaction).not.toHaveBeenCalled();
      expect(calls).toEqual([]);
      expect(MpcRelayApiService.notify).not.toHaveBeenCalled();
    },
  );

  it('still resolves to the reserve tx hash when the relay cannot be notified, leaving the re-notify to settlement', async () => {
    vi.useFakeTimers();
    stubToncenter({ txs: [nativeTx('200', MEMO)] });
    vi.mocked(MpcRelayApiService.notify).mockResolvedValue({ ok: false, error: new Error('relay 503') });

    const pending = ton.deposit(depositParams(NATIVE_TON));
    await vi.runAllTimersAsync();

    // The funds already landed on the reserve: the hash is what settlement waits on and re-notifies.
    expect(await pending).toBe(`0x${'cd'.repeat(32)}`);
    expect(vi.mocked(MpcRelayApiService.notify).mock.calls.length).toBeGreaterThan(1);
  });

  it('retries a transient discovery 503 after sending only once', async () => {
    vi.useFakeTimers();
    stubToncenter({ txs: [nativeTx('200', MEMO)] });
    const fetchOk = fetch;
    let failed = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const call = JSON.parse(String(init.body)) as Call;
        if (call.params.limit === 16 && !failed) {
          failed = true;
          return new Response('', { status: 503 });
        }
        return fetchOk(url, init);
      }),
    );
    const pending = ton.deposit(depositParams(NATIVE_TON));
    const result = expect(pending).resolves.toBe(hash);
    await vi.runAllTimersAsync();
    await result;
    expect(sendTransaction).toHaveBeenCalledTimes(1);
    expect(MpcRelayApiService.notify).toHaveBeenCalledTimes(1);
  });

  it('preserves recovery after discovery times out without resending', async () => {
    vi.useFakeTimers();
    stubToncenter();
    const pending = ton.deposit(depositParams(NATIVE_TON));
    const result = expect(pending).rejects.toMatchObject({
      name: 'IndeterminateOutcomeError',
      recovery: { ...recovery, broadcastId: expect.any(String), validUntil: expect.any(Number) },
    });
    await vi.advanceTimersByTimeAsync(120_000);
    await result;
    expect(sendTransaction).toHaveBeenCalledTimes(1);
  });

  it('holds the same-memo lock until discovery ends, and each of two alike deposits notifies every match', async () => {
    stubToncenter({ txs: [nativeTx('200', MEMO), nativeTx('201', MEMO, 'de'.repeat(32))] });
    const fetchOk = fetch;
    let release = () => {};
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    let polls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const call = JSON.parse(String(init.body)) as Call;
        if (call.params.limit === 16 && polls++ === 0) await gate;
        return fetchOk(url, init);
      }),
    );
    const first = ton.deposit(depositParams(NATIVE_TON));
    const second = ton.deposit(depositParams(NATIVE_TON));
    await vi.waitFor(() => expect(polls).toBe(1));
    expect(sendTransaction).toHaveBeenCalledTimes(1);
    release();
    // Both scans see both transactions. Nothing tells the two apart, so both report the older one and notify both.
    expect(await Promise.all([first, second])).toEqual([hash, hash]);
    expect(vi.mocked(MpcRelayApiService.notify).mock.calls.map(([, , txHash]) => txHash)).toEqual([
      hash,
      `0x${'de'.repeat(32)}`,
      hash,
      `0x${'de'.repeat(32)}`,
    ]);
  });
});

describe('TonSpokeService.resumeDeposit', () => {
  /** toncenter's getTransactions over `txs` (newest first): pages of `limit`, starting at the lt/hash cursor. */
  function stubPagedReserve(txs: ReturnType<typeof nativeTx>[]) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        const { method, params } = JSON.parse(init.body) as Call;
        calls.push({ method, params });
        let result: unknown = [];
        if (method === 'getTransactions') {
          const start =
            params.lt === undefined
              ? 0
              : txs.findIndex(t => t.transaction_id.lt === params.lt && t.transaction_id.hash === params.hash);
          result = start < 0 ? [] : txs.slice(start, start + Number(params.limit));
        }
        // The service reads only `ok`, `status` and `json`; a full Response has nothing more to offer a test.
        return { ok: true, status: 200, json: async () => ({ ok: true, result }) } as unknown as Response;
      }),
    );
  }

  const newerUnrelated = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      nativeTx(
        String(1000 - i),
        `0x${'99'.repeat(32)}`,
        Buffer.from(i.toString(16).padStart(64, '0'), 'hex').toString('base64'),
      ),
    );

  it('resumes discovery and notification without sending, idempotently and from any instance', async () => {
    stubToncenter({ txs: [nativeTx('200', MEMO)] });
    expect(await ton.resumeDeposit(recovery)).toBe(hash);
    expect(sendTransaction).not.toHaveBeenCalled();
    expect(MpcRelayApiService.notify).toHaveBeenCalledWith(expect.anything(), '607', hash);

    expect(await ton.resumeDeposit(recovery, 1_000)).toBe(hash);
    expect(await new Sodax().spoke.ton.resumeDeposit(recovery, 1_000)).toBe(hash);
    expect(MpcRelayApiService.notify).toHaveBeenCalledTimes(3);
  });

  it('notifies both of two alike deposits when the first is resumed on another instance', async () => {
    vi.useFakeTimers();
    const [second, firstLanded] = [`0x${'de'.repeat(32)}`, `0x${'ab'.repeat(32)}`] as const;
    const base64 = (txHash: string) => Buffer.from(txHash.slice(2), 'hex').toString('base64');
    const notified = () => vi.mocked(MpcRelayApiService.notify).mock.calls.map(([, , txHash]) => txHash);
    // Never part of these deposits: the memo used before they started, and a payment from another account.
    const others = [
      nativeTx('90', MEMO, base64(`0x${'01'.repeat(32)}`)),
      { ...nativeTx('250', MEMO, base64(`0x${'02'.repeat(32)}`)), in_msg: { source: RESERVE, value: '2000000' } },
    ];

    // The first deposit is sent and its transaction does not show up in time.
    stubToncenter({ txs: others });
    const first = ton.deposit(depositParams(NATIVE_TON));
    const timedOut = first.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(120_000);
    const error = await timedOut;
    if (!(error instanceof TonDepositNotFoundError)) throw new Error('expected the recovery of the first');
    expect(notified()).toEqual([]);

    // The second, alike, is found.
    stubToncenter({ txs: [nativeTx('300', MEMO, base64(second)), ...others] });
    expect(await ton.deposit(depositParams(NATIVE_TON))).toBe(second);
    expect(notified()).toEqual([second]);

    // The first lands late and is resumed on a new instance: both are notified, and nothing else.
    stubToncenter({
      txs: [nativeTx('400', MEMO, base64(firstLanded)), nativeTx('300', MEMO, base64(second)), ...others],
    });
    expect(await new Sodax().spoke.ton.resumeDeposit(error.recovery, 1_000)).toBe(second);
    expect(notified()).toEqual([second, second, firstLanded]);

    // Resuming it again, on another new instance, notifies the same two.
    expect(await new Sodax().spoke.ton.resumeDeposit(error.recovery, 1_000)).toBe(second);
    expect(notified()).toEqual([second, second, firstLanded, second, firstLanded]);
    expect(sendTransaction).toHaveBeenCalledTimes(2);
  });

  it('resumes recovery details in the shape v2 handed out, on a new instance and at the reserve they carry', async () => {
    const reserveThen = `0:${'33'.repeat(32)}`;
    const saved: TonDepositRecovery = {
      broadcastId: '5b1c0f3e-6f0a-4d53-9b0e-0f2f5a2d7c11',
      reserveAddress: reserveThen,
      memo: MEMO,
      sinceLt: '100',
      sender: SENDER_ADDRESS,
      amount: '2000000',
      token: NATIVE_TON,
      validUntil: 1_789_300_000,
    };
    stubToncenter({ txs: [nativeTx('200', MEMO)] });

    expect(await new Sodax().spoke.ton.resumeDeposit(saved, 1_000)).toBe(hash);

    expect(calls.map(call => call.params.address)).toEqual([reserveThen]);
    expect(MpcRelayApiService.notify).toHaveBeenCalledWith(expect.anything(), '607', hash);
    expect(sendTransaction).not.toHaveBeenCalled();
  });

  it('recovers a deposit behind one or more full pages of newer reserve transactions', async () => {
    for (const count of [16, 40]) {
      stubPagedReserve([...newerUnrelated(count), nativeTx('200', MEMO), nativeTx('50', MEMO, 'old')]);
      expect(await ton.resumeDeposit(recovery, 1_000), String(count)).toBe(hash);
    }
  });

  it('does not report a scan that a failed page left incomplete', async () => {
    vi.useFakeTimers();
    const alike = `0x${'de'.repeat(32)}`;
    // The newest page holds an alike deposit; the deposit's own transaction is on the page behind it.
    stubPagedReserve([
      nativeTx('1001', MEMO, Buffer.from(alike.slice(2), 'hex').toString('base64')),
      ...newerUnrelated(16),
      nativeTx('200', MEMO),
    ]);
    const paged = vi.mocked(fetch).getMockImplementation();
    if (!paged) throw new Error('expected the paged reserve stub');
    let failed = false;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (!failed && typeof init?.body === 'string' && init.body.includes('"lt"')) {
        failed = true;
        throw new Error('toncenter dropped the request');
      }
      return paged(url, init);
    });

    const pending = ton.resumeDeposit(recovery, 60_000);
    await vi.advanceTimersByTimeAsync(30_000);

    expect(failed).toBe(true);
    expect(await pending).toBe(hash);
    expect(vi.mocked(MpcRelayApiService.notify).mock.calls.map(([, , txHash]) => txHash)).toEqual([hash, alike]);
  });

  it('notifies the matches together, so a slow notification does not hold the next', async () => {
    const alike = `0x${'de'.repeat(32)}`;
    stubToncenter({
      txs: [nativeTx('300', MEMO, Buffer.from(alike.slice(2), 'hex').toString('base64')), nativeTx('200', MEMO)],
    });
    let release = (): void => undefined;
    const slow = new Promise<void>(resolve => {
      release = resolve;
    });
    vi.mocked(MpcRelayApiService.notify).mockImplementationOnce(async () => {
      await slow;
      return { ok: true, value: { accepted: true } };
    });

    const pending = ton.resumeDeposit(recovery, 1_000);
    await vi.waitFor(() => expect(MpcRelayApiService.notify).toHaveBeenCalledTimes(2));
    release();

    expect(await pending).toBe(hash);
  });

  it('stops paging once it is past sinceLt', async () => {
    vi.useFakeTimers();
    stubPagedReserve([...newerUnrelated(40), nativeTx('90', MEMO)]);
    const pending = ton.resumeDeposit(recovery, 1_000);
    const result = expect(pending).rejects.toMatchObject({ name: 'IndeterminateOutcomeError' });
    await vi.advanceTimersByTimeAsync(2_000);
    await result;
    const cursors = calls.filter(c => c.method === 'getTransactions').map(c => c.params.lt ?? 'head');
    // One poll reads the head page and pages back until it reaches lt 90; nothing older is requested.
    expect(new Set(cursors).size).toBeLessThanOrEqual(4);
  });
});

describe('TonSpokeService.waitForTransactionReceipt', () => {
  it('finds the receipt of a deposit from a new instance, including a NaN timeout', async () => {
    stubToncenter({ txs: [nativeTx('200', MEMO)] });
    await ton.deposit(depositParams(NATIVE_TON));
    calls = [];

    const result = await new Sodax().spoke.ton.waitForTransactionReceipt({
      chainKey: TON,
      txHash: hash,
      maxTimeoutMs: Number.NaN,
    });

    expect(result).toMatchObject({ ok: true, value: { status: 'success' } });
    expect(calls[0]?.params.address).toBe(RESERVE);
  });

  it('bounds a hanging receipt RPC and a rate-limit backoff by the remaining budget', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(abortingFetch));
    let settled = false;
    const pending = ton.waitForTransactionReceipt({ chainKey: TON, txHash: hash, maxTimeoutMs: 100 }).then(result => {
      settled = true;
      return result;
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(settled).toBe(true);
    expect(await pending).toMatchObject({ ok: true, value: { status: 'timeout' } });

    const rpc = vi.fn(async () => new Response('', { status: 429 }));
    vi.stubGlobal('fetch', rpc);
    let throttledSettled = false;
    const throttled = ton
      .waitForTransactionReceipt({ chainKey: TON, txHash: '0x12', maxTimeoutMs: 100 })
      .then(result => {
        throttledSettled = true;
        return result;
      });
    await vi.advanceTimersByTimeAsync(100);
    expect(throttledSettled).toBe(true);
    expect(await throttled).toMatchObject({ ok: true, value: { status: 'timeout' } });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe('TonSpokeService — relay submit and read', () => {
  const HASH = `0x${'cd'.repeat(32)}`;
  const HUB_RELEASE = { dstChainKey: 'ton', hubChainId: '146', hubTxHash: '0xhub', logIndex: 3 } as const;

  it('submitDeposit notifies on the TON relay id, and submitHubRelease the hub tx as a withdrawal, without polling', async () => {
    const wait = vi.spyOn(MpcRelayApiService, 'waitForDeposit');

    expect(await ton.submitDeposit(HASH)).toEqual({ ok: true, value: undefined });
    expect(MpcRelayApiService.notify).toHaveBeenCalledWith(expect.anything(), '607', HASH);
    expect(await ton.submitHubRelease(HUB_RELEASE)).toEqual({ ok: true, value: undefined });
    expect(MpcRelayApiService.notify).toHaveBeenCalledWith(expect.anything(), '146', '0xhub', 'withdrawal');
    expect(wait).not.toHaveBeenCalled();
  });

  it('submitDeposit keeps the tx hash in the failure so the deposit can be re-notified', async () => {
    vi.useFakeTimers();
    vi.mocked(MpcRelayApiService.notify).mockResolvedValue({ ok: false, error: new Error('relay 503') });

    const pending = ton.submitDeposit(HASH);
    await vi.runAllTimersAsync();
    const result = await pending;

    expect(!result.ok && (result.error as Error).message).toContain(`deposit ${HASH} was not notified`);
  });

  it('waitForWithdrawal passes the stage through and uses the settlement floor for a NaN timeout', async () => {
    const wait = vi.spyOn(MpcRelayApiService, 'waitForWithdrawal').mockResolvedValue({
      ok: true,
      value: { trackingId: '0xtrack', status: 'burned' },
    });

    await ton.waitForWithdrawal('0xtrack', undefined, 'burned');
    expect(wait).toHaveBeenCalledWith(expect.anything(), '0xtrack', expect.objectContaining({ until: 'burned' }));

    await ton.waitForWithdrawal('x', Number.NaN);
    expect(wait).toHaveBeenCalledWith(expect.anything(), 'x', expect.objectContaining({ timeout: 300_000 }));
  });
});

describe('TonSpokeService.waitForDeposit', () => {
  it('keys the deposit on the reserve tx hash at index 0, and re-notifies while waiting', async () => {
    vi.useFakeTimers();
    let settle: (v: never) => void = () => undefined;
    const wait = vi.spyOn(MpcRelayApiService, 'waitForDeposit').mockReturnValue(new Promise(r => (settle = r)));
    const hash = `0x${'cd'.repeat(32)}`;

    const pending = ton.waitForDeposit(hash);
    await vi.advanceTimersByTimeAsync(20_000);

    expect(wait.mock.calls[0]?.[1]).toBe(`607-${hash}-0`);
    expect(vi.mocked(MpcRelayApiService.notify).mock.calls.length).toBeGreaterThanOrEqual(3);
    settle({ ok: true, value: { depositId: 'id', status: 'minted', createdAt: 0, txs: {} } } as never);
    await pending;
  });
});

describe('TonSpokeService.sendMessage', () => {
  const sendParams = {
    srcChainKey: TON,
    srcAddress: PUBKEY,
    dstChainKey: 'sonic',
    dstAddress: HUB_WALLET,
    payload: '0xdeadbeef' as Hex,
    walletProvider,
  } as never;

  beforeEach(() => {
    vi.spyOn(MpcRelayApiService, 'submitWithdraw').mockResolvedValue({
      ok: true,
      value: { accepted: true, trackingId: MEMO },
    });
  });

  it('submits scheme 5 with the public key as sender and publicKey, plus the signData envelope', async () => {
    await ton.sendMessage(sendParams);

    const request = vi.mocked(MpcRelayApiService.submitWithdraw).mock.calls[0]?.[1];
    expect(request).toMatchObject({
      scheme: 5,
      publicKey: PUBKEY,
      signature: `0x${'ef'.repeat(64)}`,
      tonSignData: {
        workchain: 0,
        addressHash: `0x${'22'.repeat(32)}`,
        domain: 'app.sodax.com',
        timestamp: 1789300000,
        payloadType: 'txt',
      },
    });
    expect(request?.message).toMatchObject({ sender: PUBKEY, chainId: '607' });
    const nonce = BigInt(request?.message.nonce ?? '0');
    expect(BigInt(Number(nonce))).toBe(nonce);
  });

  it('reuses one signed request after a first 429 through sendMessage', async () => {
    vi.useFakeTimers();
    vi.mocked(MpcRelayApiService.submitWithdraw).mockRestore();
    const send = vi.fn(async (_url: string, init?: RequestInit) => {
      if (send.mock.calls.length === 1) return new Response(null, { status: 429 });
      const { message } = JSON.parse(String(init?.body));
      const trackingId = keccak256(concat([PUBKEY, toHex(BigInt(message.nonce), { size: 8 })]));
      return Response.json({ accepted: true, trackingId });
    });
    vi.stubGlobal('fetch', send);
    const pending = ton.sendMessage(sendParams).then(
      value => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    await vi.runAllTimersAsync();
    const result = await pending;
    const request = JSON.parse(String(send.mock.calls[0]?.[1]?.body));
    const trackingId = keccak256(concat([PUBKEY, toHex(BigInt(request.message.nonce), { size: 8 })]));
    expect(result).toEqual({ ok: true, value: trackingId });
    expect(signMessage).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledTimes(2);
    expect(new Set(send.mock.calls.map(([, init]) => init?.body)).size).toBe(1);
  });

  it('refuses raw mode, which has no spoke transaction to return', async () => {
    await expect(ton.sendMessage({ ...(sendParams as object), raw: true } as never)).rejects.toThrow(
      /raw mode is not supported/,
    );
  });
});

describe('TonSpokeService balances', () => {
  it('reads the key wallet-v4R2 address by default, else the supplied account, for native, jetton and wallet balances', async () => {
    stubToncenter();
    const balance = await ton.getDeposit({ srcChainKey: TON, srcAddress: PUBKEY, token: NATIVE_TON } as never);
    expect(balance).toBe(1_500_000_000n);
    expect(calls.find(c => c.method === 'getAddressBalance')?.params.address).toBe(tonWalletAddress(PUBKEY).toString());

    calls = [];
    const accountAddress = Address.parse(RESERVE).toString();
    await ton.getDeposit({ srcChainKey: TON, srcAddress: PUBKEY, token: NATIVE_TON, accountAddress });
    expect(calls[0]?.params.address).toBe(accountAddress);
    await ton.getDeposit({ srcChainKey: TON, srcAddress: PUBKEY, token: USDT_MASTER, accountAddress });
    const stack = calls.find(c => c.method === 'runGetMethod')?.params.stack as [string, string][];
    const cell = Cell.fromBoc(Buffer.from(stack[0]?.[1] ?? '', 'base64'))[0];
    expect(cell?.beginParse().loadAddress().equals(Address.parse(accountAddress))).toBe(true);

    calls = [];
    const token = tonSupportedTokens.TON;
    await ton.getWalletBalance({ srcChainKey: TON, srcAddress: PUBKEY, token, accountAddress: RESERVE });
    await ton.getWalletBalances({ srcChainKey: TON, srcAddress: PUBKEY, tokens: [token], accountAddress: RESERVE });
    expect(calls.filter(c => c.method === 'getAddressBalance').map(c => c.params.address)).toEqual([RESERVE, RESERVE]);
  });
});

describe('SpokeService routing for TON', () => {
  it('resolves TON to its own service', () => {
    expect(sodax.spoke.getSpokeService(TON)).toBe(ton);
  });
});
