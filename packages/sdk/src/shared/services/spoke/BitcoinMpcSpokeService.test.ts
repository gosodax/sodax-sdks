import * as ecc from '@bitcoinerlab/secp256k1';
import { ChainKeys, IndeterminateOutcomeError } from '@sodax/types';
import { base64 } from '@scure/base';
import { crypto as btcCrypto, networks, payments, Psbt, Transaction } from 'bitcoinjs-lib';
import { sha256 } from '@noble/hashes/sha256';
import type { Hex } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sodax } from '../../entities/Sodax.js';
import { encodeAddress } from '../../utils/shared-utils.js';
import * as MpcRelayApiService from '../mpcRelay/MpcRelayApiService.js';
import type { BitcoinPaymentStore, SavedBitcoinPayment } from './bitcoin-mpc-payment.js';
import { HUB_WALLET, depositParamsFor } from './spoke-test-fixtures.js';

const sodax = new Sodax();
const service = sodax.spoke.bitcoinMpc;
const CHAIN = ChainKeys.BITCOIN_MPC_MAINNET;
const NATIVE = '0x0000000000000000000000000000000000000000';
const RESERVE = sodax.config.getChainConfig(CHAIN).addresses.reserve;
const MEMO = MpcRelayApiService.computePayloadHash(HUB_WALLET, '0x');
const AMOUNT = 20_000n;

const PRIV = Buffer.from('11'.repeat(32), 'hex');
const PUB = Buffer.from(ecc.pointFromScalar(PRIV, true) ?? []);
const X_ONLY = PUB.subarray(1);
const P2WPKH = payments.p2wpkh({ pubkey: PUB, network: networks.bitcoin }).address ?? '';
const P2TR = payments.p2tr({ internalPubkey: X_ONLY, network: networks.bitcoin }).address ?? '';
const P2PKH_PAYMENT = payments.p2pkh({ pubkey: PUB, network: networks.bitcoin });
const P2PKH = P2PKH_PAYMENT.address ?? '';
const P2PKH_SCRIPT = P2PKH_PAYMENT.output ?? Buffer.alloc(0);
const TWEAKED = (() => {
  const priv = PUB[0] === 3 ? Buffer.from(ecc.privateNegate(PRIV)) : PRIV;
  return Buffer.from(ecc.privateAdd(priv, btcCrypto.taggedHash('TapTweak', X_ONLY)) ?? []);
})();
const OUTPUT_KEY = Buffer.from(ecc.xOnlyPointFromScalar(TWEAKED));

type Esplora = {
  utxos: unknown[];
  feeRate: number;
  broadcastFails?: boolean;
  broadcastReject?: string;
  /** The node does not show a transaction it was not sent. */
  unknownTx?: boolean;
  /** The confirmed transaction that spent every coin asked about. */
  spender?: string;
};
let esplora: Esplora;
let broadcasts: string[];

function stubEsplora(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const path = url.slice(url.indexOf('/api') + '/api'.length);
      const answer = (json: unknown) => new Response(JSON.stringify(json));
      if (path.endsWith('/utxo')) return answer(esplora.utxos);
      if (path === '/fee-estimates') return answer({ '3': esplora.feeRate });
      if (path === '/tx' && init?.method === 'POST') {
        const raw = String(init.body);
        broadcasts.push(raw);
        if (esplora.broadcastReject) return new Response(esplora.broadcastReject, { status: 400 });
        if (esplora.broadcastFails) return new Response('connection reset', { status: 502 });
        return new Response(Transaction.fromHex(raw).getId());
      }
      // As Esplora does: `/status` answers 200 for an unknown transaction too, only `/tx/<txid>` answers 404.
      if (path.endsWith('/status')) {
        return answer(esplora.unknownTx ? { confirmed: false } : { confirmed: true, block_height: 900_000 });
      }
      if (path.includes('/outspend/')) {
        const { spender } = esplora;
        return answer(spender ? { spent: true, txid: spender, vin: 0, status: { confirmed: true } } : { spent: false });
      }
      if (/^\/tx\/[0-9a-f]{64}$/.test(path)) {
        const txid = path.slice('/tx/'.length);
        const accepted = !esplora.broadcastReject && !esplora.broadcastFails;
        const isBroadcast = accepted && broadcasts.some(raw => Transaction.fromHex(raw).getId() === txid);
        if (!esplora.unknownTx || isBroadcast) return answer({ txid });
      }
      return new Response('unexpected', { status: 404 });
    }),
  );
}

const utxo = (n: number, value: number, confirmed = true) => ({
  txid: n.toString(16).padStart(64, 'c'),
  vout: 0,
  value,
  status: { confirmed },
});

/** A wallet double that really signs the PSBT it is given, optionally tampering with the result. */
function walletFor(address: string, tamper?: (psbt: Psbt) => void) {
  const taproot = address === P2TR;
  return {
    chainType: 'BITCOIN' as const,
    getWalletAddress: vi.fn(async () => address),
    getPublicKey: vi.fn(async () => PUB.toString('hex')),
    signTransaction: vi.fn(async (psbtBase64: string) => {
      const psbt = Psbt.fromBase64(psbtBase64);
      if (tamper) tamper(psbt);
      psbt.signAllInputs(
        taproot
          ? {
              publicKey: Buffer.concat([Buffer.from([2]), OUTPUT_KEY]),
              sign: (h: Buffer) => Buffer.from(ecc.sign(h, TWEAKED)),
              signSchnorr: (h: Buffer) => Buffer.from(ecc.signSchnorr(h, TWEAKED)),
            }
          : { publicKey: PUB, sign: (h: Buffer) => Buffer.from(ecc.sign(h, PRIV)) },
      );
      psbt.finalizeAllInputs();
      return psbt.extractTransaction().toHex();
    }),
    signBip322Message: vi.fn(async (_text: string) => ''),
    signEcdsaMessage: vi.fn(),
    sendBitcoin: vi.fn(),
  };
}

const depositParams = (address: string, wallet: ReturnType<typeof walletFor>, extra: object = {}) =>
  depositParamsFor({ srcChainKey: CHAIN, srcAddress: address, amount: AMOUNT, walletProvider: wallet })(NATIVE, extra);

const registration = (overrides: object = {}) => ({
  ok: true as const,
  value: {
    depositMethod: 'memo' as const,
    reserveAddress: RESERVE,
    memo: MEMO,
    payloadHash: MEMO,
    path: 'm',
    hubWallet: HUB_WALLET,
    ...overrides,
  },
});

beforeEach(() => {
  broadcasts = [];
  esplora = { utxos: [utxo(1, 50_000)], feeRate: 2.4 };
  stubEsplora();
  vi.spyOn(MpcRelayApiService, 'getDepositAddress').mockResolvedValue(registration() as never);
  vi.spyOn(MpcRelayApiService, 'notify').mockResolvedValue({ ok: true, value: { accepted: true } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('BitcoinMpcSpokeService.deposit', () => {
  it.each([
    ['P2WPKH', P2WPKH],
    ['Taproot', P2TR],
  ])('%s: pays the reserve with the memo, broadcasts, notifies and returns the txid', async (_label, address) => {
    const wallet = walletFor(address);
    const txid = await service.deposit(depositParams(address, wallet));
    expect(broadcasts).toHaveLength(1);
    const tx = Transaction.fromHex(broadcasts[0] ?? '');
    expect(txid).toBe(tx.getId());
    expect(BigInt(tx.outs[0]?.value ?? 0)).toBe(AMOUNT);
    expect(tx.outs[1]?.script.toString('hex')).toBe(`6a20${MEMO.slice(2)}`);
    expect(MpcRelayApiService.notify).toHaveBeenCalledWith(expect.any(String), '322', txid);
    expect(MpcRelayApiService.getDepositAddress).toHaveBeenCalledWith(expect.any(String), address, '322', '0x');
  });

  it('spends confirmed UTXOs only', async () => {
    esplora.utxos = [utxo(1, 50_000, false), utxo(2, 40_000)];
    await service.deposit(depositParams(P2WPKH, walletFor(P2WPKH)));
    const tx = Transaction.fromHex(broadcasts[0] ?? '');
    expect(tx.ins.map(i => Buffer.from(i.hash).reverse().toString('hex'))).toEqual([utxo(2, 0).txid]);
  });

  describe('raw mode', () => {
    const rawDeposit = (srcAddress: string, srcPublicKey?: string) =>
      service.deposit<true>({
        srcChainKey: CHAIN,
        srcAddress,
        srcPublicKey,
        to: HUB_WALLET,
        token: NATIVE,
        amount: AMOUNT,
        data: '0x',
        raw: true,
      });

    it.each([
      ['P2WPKH', P2WPKH, undefined],
      ['Taproot', P2TR, PUB.toString('hex')],
      ['Taproot with an x-only key', P2TR, X_ONLY.toString('hex')],
    ])('returns a %s payment that signs to the transaction a wallet deposit broadcasts', async (_l, from, publicKey) => {
      const { psbt, ...raw } = await rawDeposit(from, publicKey);
      expect(raw).toEqual({ from, to: RESERVE, value: AMOUNT, data: MEMO.slice(2), token: NATIVE });
      expect(broadcasts).toHaveLength(0);
      expect(MpcRelayApiService.notify).not.toHaveBeenCalled();

      const wallet = walletFor(from);
      const signed = Transaction.fromHex(await wallet.signTransaction(psbt));
      await service.deposit(depositParams(from, wallet));
      expect(broadcasts.map(hex => Transaction.fromHex(hex).getId())).toEqual([signed.getId()]);
    });

    it('builds a legacy PSBT with the previous transactions a wallet needs', async () => {
      const prev = new Transaction();
      prev.addInput(Buffer.alloc(32, 7), 0);
      prev.addOutput(P2PKH_SCRIPT, 50_000);
      esplora.utxos = [{ ...utxo(1, 50_000), txid: prev.getId() }];
      const answer = vi.mocked(fetch).getMockImplementation();
      vi.mocked(fetch).mockImplementation(async (input, init) =>
        String(input).endsWith(`/tx/${prev.getId()}/hex`)
          ? new Response(prev.toHex())
          : (answer?.(input, init) ?? new Response('unexpected', { status: 404 })),
      );
      const { psbt } = await rawDeposit(P2PKH);
      const tx = Transaction.fromHex(await walletFor(P2PKH).signTransaction(psbt));
      expect(BigInt(tx.outs[0]?.value ?? 0)).toBe(AMOUNT);
    });

    it.each([
      ['no public key', undefined, /needs the wallet public key/],
      ['a malformed public key', 'abcd', /does not derive the Taproot sender/],
      ['the public key of another address', '02'.padEnd(66, '1'), /does not derive the Taproot sender/],
    ])('refuses a Taproot sender with %s', async (_label, publicKey, error) => {
      await expect(rawDeposit(P2TR, publicKey)).rejects.toThrow(error);
    });

    it('fails when the sender cannot cover the amount and the fee', async () => {
      esplora.utxos = [utxo(1, 20_100)];
      await expect(rawDeposit(P2WPKH)).rejects.toThrow('not enough spendable BTC');
    });
  });

  it.each([
    ['a reserve other than the configured one', { reserveAddress: P2WPKH }, /not the configured reserve/],
    ['a different hub wallet', { hubWallet: '0x2222222222222222222222222222222222222222' }, /relay derives hub wallet/],
    ['a memo that does not commit to the payload', { memo: `0x${'00'.repeat(32)}` }, /does not commit/],
    ['address mode', { depositMethod: 'address' }, /expected memo/],
  ])('refuses %s before signing', async (_label, overrides, error) => {
    vi.mocked(MpcRelayApiService.getDepositAddress).mockResolvedValue(registration(overrides) as never);
    const wallet = walletFor(P2WPKH);
    await expect(service.deposit(depositParams(P2WPKH, wallet))).rejects.toThrow(error);
    expect(wallet.signTransaction).not.toHaveBeenCalled();
  });

  it('refuses a P2SH sender before calling the relay', async () => {
    const sender = '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy';
    await expect(service.deposit(depositParams(sender, walletFor(sender)))).rejects.toThrow(/cannot own/);
    expect(MpcRelayApiService.getDepositAddress).not.toHaveBeenCalled();
  });

  it('refuses a token other than native BTC', async () => {
    const params = depositParamsFor({
      srcChainKey: CHAIN,
      srcAddress: P2WPKH,
      amount: AMOUNT,
      walletProvider: walletFor(P2WPKH),
    })('0x1234567890123456789012345678901234567890');
    await expect(service.deposit(params)).rejects.toThrow(/native BTC only/);
  });

  it('refuses a Taproot wallet whose public key does not derive the sender', async () => {
    const wallet = walletFor(P2TR);
    wallet.getPublicKey.mockResolvedValue(`02${'55'.repeat(32)}`);
    await expect(service.deposit(depositParams(P2TR, wallet))).rejects.toThrow(/does not derive the Taproot sender/);
  });

  it('refuses a wallet that redirects the change, without broadcasting', async () => {
    const wallet = walletFor(P2WPKH, psbt => {
      const thief = payments.p2wpkh({ hash: Buffer.alloc(20, 9), network: networks.bitcoin }).output;
      if (!thief) throw new Error('no script');
      // Rebuild the change output to a foreign script: PSBT outputs are immutable, so tamper the global tx.
      (psbt.data.globalMap.unsignedTx as unknown as { tx: Transaction }).tx.outs[2] = {
        script: thief,
        value: psbt.txOutputs[2]?.value ?? 0,
      };
    });
    await expect(service.deposit(depositParams(P2WPKH, wallet))).rejects.toThrow(/different payment/);
    expect(broadcasts).toHaveLength(0);
  });

  it('throws IndeterminateOutcomeError with the txid when the broadcast fails, and still notifies it', async () => {
    esplora.broadcastFails = true;
    const err = await service.deposit(depositParams(P2WPKH, walletFor(P2WPKH))).catch(e => e);
    expect(err).toBeInstanceOf(IndeterminateOutcomeError);
    const txid = Transaction.fromHex(broadcasts[0] ?? '').getId();
    expect(err.txHash).toBe(txid);
    expect(MpcRelayApiService.notify).toHaveBeenCalledWith(expect.any(String), '322', txid);
  });

  it.each([
    ['resolves to the txid', false],
    ['keeps the txid in the uncertain error', true],
  ])('%s when notify fails and the app logger throws', async (_label, broadcastFails) => {
    // The retry waits between attempts; on real timers that is seconds and times out under load.
    vi.useFakeTimers();
    esplora.broadcastFails = broadcastFails;
    vi.mocked(MpcRelayApiService.notify).mockResolvedValue({ ok: false, error: new Error('relay 503') });
    const warn = vi.spyOn(sodax.config.logger, 'warn').mockImplementation(() => {
      throw new Error('logger unavailable');
    });
    const pending = service.deposit(depositParams(P2WPKH, walletFor(P2WPKH))).catch((error: unknown) => error);
    await vi.runAllTimersAsync();
    const outcome = await pending;
    vi.useRealTimers();

    const txid = Transaction.fromHex(broadcasts[0] ?? '').getId();
    expect(outcome instanceof IndeterminateOutcomeError ? outcome.txHash : outcome).toBe(txid);
    expect(outcome instanceof IndeterminateOutcomeError).toBe(broadcastFails);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('sends nothing when the wallet approves too close to the deadline', async () => {
    const wallet = walletFor(P2WPKH);
    const deadline = BigInt(Math.floor(Date.now() / 1_000)) + 3_000n; // under an hour left once the user approved
    await expect(service.deposit(depositParams(P2WPKH, wallet, { deadline }))).rejects.toThrow(/no BTC was sent/);
    expect(wallet.signTransaction).toHaveBeenCalledOnce();
    expect(broadcasts).toHaveLength(0);
    await service.deposit(depositParams(P2WPKH, walletFor(P2WPKH), { deadline: deadline + 4_200n }));
    expect(broadcasts).toHaveLength(1);
  });

  it('refuses a deposit the confirmed UTXOs cannot cover', async () => {
    esplora.utxos = [utxo(1, 20_100)];
    await expect(service.deposit(depositParams(P2WPKH, walletFor(P2WPKH)))).rejects.toThrow(/not enough spendable BTC/);
  });

  it('(P2PKH) fetches the previous transaction only for the selected input, then pays the reserve', async () => {
    // Two confirmed legacy coins; largest-first selection takes only the 50,000 one, so only its prevTx is fetched.
    const funding = (value: number) => {
      const prev = new Transaction();
      prev.addInput(Buffer.alloc(32, 7), value);
      prev.addOutput(Buffer.from(P2PKH_SCRIPT), value);
      return { id: prev.getId(), hex: prev.toHex(), value };
    };
    const big = funding(50_000);
    const small = funding(40_000);
    const hexFetched: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const path = url.slice(url.indexOf('/api') + '/api'.length);
        if (path.endsWith('/utxo'))
          return new Response(
            JSON.stringify(
              [big, small].map(f => ({ txid: f.id, vout: 0, value: f.value, status: { confirmed: true } })),
            ),
          );
        if (path === '/fee-estimates') return new Response(JSON.stringify({ '3': 2 }));
        if (path.startsWith('/tx/') && path.endsWith('/hex')) {
          const id = path.slice('/tx/'.length, -'/hex'.length);
          hexFetched.push(id);
          return new Response(id === big.id ? big.hex : small.hex);
        }
        if (path === '/tx' && init?.method === 'POST') {
          const raw = String(init.body);
          broadcasts.push(raw);
          return new Response(Transaction.fromHex(raw).getId());
        }
        return new Response('unexpected', { status: 404 });
      }),
    );
    await service.deposit(depositParams(P2PKH, walletFor(P2PKH)));
    expect(hexFetched).toEqual([big.id]);
    const tx = Transaction.fromHex(broadcasts[0] ?? '');
    expect(tx.ins.map(i => Buffer.from(i.hash).reverse().toString('hex'))).toEqual([big.id]);
    expect(BigInt(tx.outs[0]?.value ?? 0)).toBe(AMOUNT);
  });

  it('fails definitely without notifying when the node rejects the broadcast outright', async () => {
    esplora.broadcastReject = 'sendrawtransaction RPC error: {"code":-26,"message":"min relay fee not met, 100 < 150"}';
    const err = await service.deposit(depositParams(P2WPKH, walletFor(P2WPKH))).catch(e => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(IndeterminateOutcomeError);
    expect(broadcasts).toHaveLength(1);
    expect(MpcRelayApiService.notify).not.toHaveBeenCalled();
  });

  it('getWalletBalance and getDeposit both return what a deposit can spend', async () => {
    // The 1,000 coin is not over the inscription floor and the 60,000 one is unconfirmed.
    esplora.utxos = [utxo(1, 1_000), utxo(2, 30_000), utxo(3, 40_000), utxo(4, 60_000, false)];
    const balance = await service.getWalletBalance({
      srcChainKey: CHAIN,
      srcAddress: P2WPKH,
      token: { address: NATIVE },
    } as never);
    expect(balance).toBe(70_000n);
    expect(await service.getDeposit({ srcChainKey: CHAIN, srcAddress: P2WPKH, token: NATIVE })).toBe(70_000n);
  });

  it.each([
    ['P2SH', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy'],
    ['P2WSH', 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3'],
  ])('a %s address has nothing to deposit, whatever it holds', async (_label, srcAddress) => {
    esplora.utxos = [utxo(1, 1_000_000)];
    expect(await service.getDeposit({ srcChainKey: CHAIN, srcAddress, token: NATIVE })).toBe(0n);
    expect(await service.getMaxDepositAmount(srcAddress)).toBe(0n);
  });

  it('still refuses to read a balance for a malformed address', async () => {
    const params = { srcChainKey: CHAIN, srcAddress: 'not-an-address', token: NATIVE };
    await expect(service.getDeposit(params)).rejects.toThrow('is not a Bitcoin mainnet address');
    await expect(service.getMaxDepositAmount(params.srcAddress)).rejects.toThrow('is not a Bitcoin mainnet address');
  });

  it('reads the balance without the fee service when no coin is small enough to depend on the rate', async () => {
    // Over the ceiling, so asking for the rate would throw. At 500 sat/vB a bc1q input costs 34,000 sat to spend.
    esplora = { utxos: [utxo(1, 1_000), utxo(2, 34_001)], feeRate: 501 };
    expect(await service.getDeposit({ srcChainKey: CHAIN, srcAddress: P2WPKH, token: NATIVE })).toBe(34_001n);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('counts a small coin only while the live rate makes it worth spending, and fails without a rate', async () => {
    const balance = () => service.getDeposit({ srcChainKey: CHAIN, srcAddress: P2WPKH, token: NATIVE });
    // At 68 vB the 34,000 sat coin costs 33,932 sat to spend at 499 sat/vB, and all it holds at 500.
    esplora = { utxos: [utxo(1, 1_000_000), utxo(2, 34_000)], feeRate: 499 };
    expect(await balance()).toBe(1_034_000n);
    esplora.feeRate = 500;
    expect(await balance()).toBe(1_000_000n);
    esplora.feeRate = 501;
    await expect(balance()).rejects.toThrow('fee rate 501 sat/vB is over 500');
  });

  it('getMaxDepositAmount can still be deposited after the fee rate rises, unlike the full balance', async () => {
    esplora = { utxos: [utxo(1, 30_000), utxo(2, 40_000), utxo(3, 60_000, false)], feeRate: 10 };
    const max = await service.getMaxDepositAmount(P2WPKH);
    // Two bc1q inputs without change are 221 vB, priced at 12 sat/vB.
    expect(max).toBe(70_000n - 2_652n);
    esplora.feeRate = 12;
    await service.deposit(depositParams(P2WPKH, walletFor(P2WPKH), { amount: max }));
    expect(broadcasts).toHaveLength(1);
    await expect(service.deposit(depositParams(P2WPKH, walletFor(P2WPKH), { amount: 70_000n }))).rejects.toThrow(
      'not enough spendable BTC',
    );
  });

  it('refuses a deposit without a fee rate, even when the balance needs none', async () => {
    esplora = { utxos: [utxo(1, 1_000_000)], feeRate: 501 };
    const wallet = walletFor(P2WPKH);
    await expect(service.deposit(depositParams(P2WPKH, wallet))).rejects.toThrow('fee rate 501 sat/vB is over 500');
    expect(wallet.signTransaction).not.toHaveBeenCalled();
  });
});

describe('BitcoinMpcSpokeService — a payment an API built', () => {
  type Order = { id: string };
  function memoryStore() {
    let saved: SavedBitcoinPayment<Order> | undefined;
    return {
      load: () => saved,
      save: vi.fn((payment: SavedBitcoinPayment<Order>) => {
        saved = payment;
      }),
      clear: (txHash: string) => {
        if (saved?.txHash === txHash) saved = undefined;
      },
    } satisfies BitcoinPaymentStore<Order>;
  }
  const deadline = BigInt(Math.floor(Date.now() / 1_000) + 7_200);
  const buildPayment = async (srcAddress = P2WPKH) => {
    const { psbt } = await service.deposit<true>({
      srcChainKey: CHAIN,
      srcAddress,
      to: HUB_WALLET,
      token: NATIVE,
      amount: AMOUNT,
      data: '0x',
      raw: true,
    });
    return { psbt, srcAddress, amount: AMOUNT };
  };

  beforeEach(() => {
    esplora.unknownTx = true;
  });

  it('signs and saves without sending, then sends and submits', async () => {
    const store = memoryStore();
    const signed = await service.signPayment({
      ...(await buildPayment()),
      walletProvider: walletFor(P2WPKH),
      order: { id: 7n },
      deadline,
      store,
    });
    expect(signed).toEqual({ ok: true, value: store.load() });
    expect(store.load()).toMatchObject({ order: { id: '7' }, deadline: Number(deadline) });
    expect(broadcasts).toHaveLength(0);

    const submit = vi.fn(async () => {});
    const resumed = await service.resumePayment({ store, submit });
    const txHash = Transaction.fromHex(broadcasts[0] ?? '').getId();
    expect(resumed).toMatchObject({ ok: true, value: { txHash, sent: true } });
    expect(submit).toHaveBeenCalledWith({ id: '7' }, txHash);
    expect(MpcRelayApiService.notify).toHaveBeenCalledWith(expect.any(String), '322', txHash);
  });

  it('does not send a payment Bitcoin already has', async () => {
    const store = memoryStore();
    const payment = await buildPayment();
    await service.signPayment({ ...payment, walletProvider: walletFor(P2WPKH), order: { id: 'a' }, deadline, store });
    esplora.unknownTx = false;
    const submit = vi.fn(async () => {});
    expect(await service.resumePayment({ store, submit })).toMatchObject({ ok: true, value: { sent: true } });
    expect(broadcasts).toHaveLength(0);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('submits again without paying again when the first submit failed', async () => {
    const store = memoryStore();
    const payment = await buildPayment();
    await service.signPayment({ ...payment, walletProvider: walletFor(P2WPKH), order: { id: 'a' }, deadline, store });
    const submit = vi.fn(async () => {}).mockRejectedValueOnce(new Error('api down'));
    expect(await service.resumePayment({ store, submit })).toMatchObject({ ok: false, error: new Error('api down') });
    expect(await service.resumePayment({ store, submit })).toMatchObject({ ok: true });
    expect(broadcasts).toHaveLength(1);
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it('lets go of a payment only once another transaction spent its coins', async () => {
    const store = memoryStore();
    const payment = await buildPayment();
    await service.signPayment({ ...payment, walletProvider: walletFor(P2WPKH), order: { id: 'a' }, deadline, store });
    // -25: Core also gives it for a payment that confirmed, so it does not settle anything.
    esplora.broadcastReject = 'sendrawtransaction RPC error: {"code":-25,"message":"bad-txns-inputs-missingorspent"}';
    const submit = vi.fn(async () => {});
    expect((await service.resumePayment({ store, submit })).ok).toBe(false);
    esplora.spender = store.load()?.txHash;
    expect((await service.resumePayment({ store, submit })).ok).toBe(false);
    expect(store.load()).toMatchObject({ attempted: true });

    esplora.spender = 'e'.repeat(64);
    expect((await service.resumePayment({ store, submit })).ok).toBe(false);
    expect(store.load()).toBeUndefined();
    expect(submit).not.toHaveBeenCalled();
  });

  it('forgets a payment the node refused, and submits nothing', async () => {
    const store = memoryStore();
    const payment = await buildPayment();
    await service.signPayment({ ...payment, walletProvider: walletFor(P2WPKH), order: { id: 'a' }, deadline, store });
    esplora.broadcastReject = 'sendrawtransaction RPC error: {"code":-26,"message":"min relay fee not met, 100 < 150"}';
    const submit = vi.fn(async () => {});
    expect((await service.resumePayment({ store, submit })).ok).toBe(false);
    expect(store.load()).toBeUndefined();
    expect(submit).not.toHaveBeenCalled();
  });

  it('does not open the wallet for another amount, another sender, or while a payment is saved', async () => {
    const store = memoryStore();
    const payment = await buildPayment();
    const walletProvider = walletFor(P2WPKH);
    const sign = (overrides: object) =>
      service.signPayment({ ...payment, walletProvider, order: { id: 'a' }, deadline, store, ...overrides });
    expect(await sign({ amount: AMOUNT + 1n })).toMatchObject({ ok: false });
    expect(await sign({ srcAddress: P2TR })).toMatchObject({ ok: false });
    expect(walletProvider.signTransaction).not.toHaveBeenCalled();
    expect((await sign({})).ok).toBe(true);
    expect(await sign({})).toMatchObject({ ok: false, error: new Error('Finish the saved Bitcoin payment first') });
    expect(walletProvider.signTransaction).toHaveBeenCalledTimes(1);
  });

  it('keeps the payment another tab saved while the wallet was open', async () => {
    const store = memoryStore();
    const other = { txHash: 'other', rawTx: '00', order: { id: 'other' } };
    const walletProvider = walletFor(P2WPKH, () => store.save(other));
    const signed = await service.signPayment({
      ...(await buildPayment()),
      walletProvider,
      order: { id: 'a' },
      deadline,
      store,
    });
    expect(signed.ok).toBe(false);
    expect(store.load()).toBe(other);
  });
});

/** BIP-322 simple P2TR signature over `text`, as a wallet returns it (base64 witness). */
function signBip322P2tr(text: string): string {
  const tag = sha256(new TextEncoder().encode('BIP0322-signed-message'));
  const msgHash = Buffer.from(sha256(Uint8Array.from([...tag, ...tag, ...new TextEncoder().encode(text)])));
  const challenge = Buffer.concat([Buffer.from([0x51, 0x20]), OUTPUT_KEY]);
  const toSpend = new Transaction();
  toSpend.version = 0;
  toSpend.addInput(Buffer.alloc(32), 0xffffffff, 0, Buffer.concat([Buffer.from([0, 0x20]), msgHash]));
  toSpend.addOutput(challenge, 0);
  const toSign = new Transaction();
  toSign.version = 0;
  toSign.addInput(toSpend.getHash(), 0, 0);
  toSign.addOutput(Buffer.from([0x6a]), 0);
  const digest = toSign.hashForWitnessV1(0, [challenge], [0], Transaction.SIGHASH_DEFAULT);
  const sig = Buffer.from(ecc.signSchnorr(digest, TWEAKED));
  return base64.encode(Buffer.concat([Buffer.from([1, 64]), sig]));
}

/** BIP-137 signature over `text`, as a wallet may answer for `bc1q` (header from 39) or `1…` (from 31, compressed key). */
function signBip137(text: string, header: 31 | 39): string {
  const magic = Buffer.from('Bitcoin Signed Message:\n');
  const msg = Buffer.from(text);
  const digest = btcCrypto.hash256(Buffer.concat([Buffer.from([magic.length]), magic, Buffer.from([msg.length]), msg]));
  const { signature, recoveryId } = ecc.signRecoverable(digest, PRIV);
  return base64.encode(Buffer.concat([Buffer.from([header + recoveryId]), Buffer.from(signature)]));
}

describe('BitcoinMpcSpokeService.sendMessage', () => {
  const PAYLOAD: Hex = '0xdeadbeef';
  const send = (address: string, wallet: ReturnType<typeof walletFor>) =>
    service.sendMessage({
      srcChainKey: CHAIN,
      srcAddress: address,
      dstAddress: HUB_WALLET,
      payload: PAYLOAD,
      walletProvider: wallet,
    } as never);

  beforeEach(() => {
    vi.spyOn(MpcRelayApiService, 'submitWithdraw').mockResolvedValue({
      ok: true,
      value: { accepted: true, trackingId: 't-1' },
    } as never);
  });

  it('submits a Taproot BIP-322 signature under scheme 9 with the output key as sender', async () => {
    const wallet = walletFor(P2TR);
    wallet.signBip322Message.mockImplementation(async (text: string) => signBip322P2tr(text));
    await expect(send(P2TR, wallet)).resolves.toBe('t-1');
    const request = vi.mocked(MpcRelayApiService.submitWithdraw).mock.calls[0]?.[1];
    expect(request?.scheme).toBe(9);
    expect(request?.message.sender).toBe(`0x${OUTPUT_KEY.toString('hex')}`);
    expect(request?.message.chainId).toBe('322');
    expect(wallet.signBip322Message.mock.calls[0]?.[0]).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it.each([
    ['bc1q', P2WPKH, 39],
    ['1…', P2PKH, 31],
  ] as const)('submits a %s wallet BIP-137 answer under scheme 8', async (_label, address, header) => {
    const wallet = walletFor(address);
    wallet.signBip322Message.mockImplementation(async (text: string) => signBip137(text, header));
    await send(address, wallet);
    expect(vi.mocked(MpcRelayApiService.submitWithdraw).mock.calls[0]?.[1].scheme).toBe(8);
  });

  it('refuses a signature from another key before submitting', async () => {
    const wallet = walletFor(P2WPKH);
    wallet.signBip322Message.mockImplementation(async (text: string) => signBip322P2tr(text));
    await expect(send(P2WPKH, wallet)).rejects.toThrow(/does not authorise/);
    expect(MpcRelayApiService.submitWithdraw).not.toHaveBeenCalled();
  });

  it('refuses raw mode', async () => {
    await expect(
      service.sendMessage({
        srcChainKey: CHAIN,
        srcAddress: P2TR,
        dstAddress: HUB_WALLET,
        payload: PAYLOAD,
        raw: true,
      } as never),
    ).rejects.toThrow(/raw mode/);
  });
});

describe('MPC Bitcoin hub wallet (AC1)', () => {
  // Recorded from the relay on 2026-12-09: POST /deposit-address {owner, data: "0x", srcChain: "322"}.
  const RECORDED = {
    owner: 'bc1p2yt8xuv22yy2jhtlg957eyucfsf5wdegtq0gy6khz57hmkv2jrps2xhc5e',
    hubWallet: '0x56eb72740a4dCcC39ab7b1Ca8DDA1A9C0c786468',
    // The sender the relay's withdraw-auth binds to the same address (scheme 9, Taproot output key).
    identity: '0x511673718a5108a95d7f4169ec93984c13473728581e826ad7153d7dd98a90c3',
  } as const;

  it('derives the hub wallet the relay returned, from relay chain 322 and the Taproot output key', async () => {
    expect(encodeAddress(CHAIN, RECORDED.owner)).toBe(RECORDED.identity);
    const readContract = vi
      .spyOn(sodax.hubProvider.publicClient, 'readContract')
      .mockResolvedValue(RECORDED.hubWallet as never);
    const wallet = await sodax.hubProvider.fetchUserHubWalletAddress(RECORDED.owner, CHAIN);
    expect(wallet).toBe(RECORDED.hubWallet);
    expect(readContract).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: 'getDeployedAddress', args: [322n, RECORDED.identity] }),
    );
  });
});
