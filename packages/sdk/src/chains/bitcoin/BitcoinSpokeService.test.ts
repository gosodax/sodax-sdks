import { afterEach, beforeEach, describe, expect, it, type Mock, type MockInstance, vi } from 'vitest';
import { ChainKeys, spokeChainConfig, type Hex, type IBitcoinWalletProvider, type XToken } from '@sodax/types';
import { keccak256, stringToBytes } from 'viem';
import { invariant } from '../../shared/utils/tiny-invariant.js';
import * as sleepModule from '../../shared/utils/sleep.js';
import { expectOk } from '../../test-utils/result.js';
import { stubFetch } from '../../test-utils/fetch.js';
import { mockBitcoinWalletProvider } from '../../test-utils/walletProviders.js';
import { Sodax } from '../../shared/entities/Sodax.js';
import { BitcoinSpokeService } from './BitcoinSpokeService.js';
import type { SendMessageParams } from '../../shared/types/spoke-types.js';
import v2 from './bitcoin-v2-deposits.fixture.json' with { type: 'json' };

const sodax = new Sodax();
const btcSpoke = sodax.spoke.bitcoin;

const BTC = ChainKeys.BITCOIN_MAINNET;
const SONIC = ChainKeys.SONIC_MAINNET;

const btcConfig = spokeChainConfig[BTC];
const BTC_ASSET_MGR = btcConfig.addresses.assetManager;
const BTC_RPC_URL = btcConfig.rpcUrl;

// A real-ish Native SegWit (bc1q / P2WPKH) address used for tests. NOT the asset manager.
const USER_ADDR = 'bc1q5q3xczsl9zlt0gjys5khjknfp40zfdmkme9ene';
// A real-ish Taproot (bc1p / P2TR) address — exercises the BIP322 branch from a Schnorr-key type.
const TAPROOT_ADDR = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const HUB_WALLET = '0x2222222222222222222222222222222222222222' as `0x${string}`;
const DST_ADDR = '0x3333333333333333333333333333333333333333' as `0x${string}`;
const TRADING_ADDR = 'bc1ptradingwallettradingwallettradingwallet000000000000000';
const TX_HASH = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

let mockBtcProvider: IBitcoinWalletProvider;
let getPublicKey: Mock<() => Promise<string>>;
let sleepSpy: MockInstance<typeof sleepModule.sleep>;

// fetch-router: install via vi.stubGlobal in beforeEach so individual tests can override the
// handler. The default returns 404 (which is how the SUT treats "tx not yet seen").
type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;
const defaultHandler: FetchHandler = () => new Response(null, { status: 404 });
let activeHandler: FetchHandler;

const setFetch = (handler: FetchHandler) => {
  activeHandler = handler;
};

beforeEach(() => {
  vi.clearAllMocks();
  sleepSpy = vi.spyOn(sleepModule, 'sleep').mockResolvedValue(undefined);
  activeHandler = defaultHandler;
  stubFetch().mockImplementation((url: string, init?: RequestInit) => Promise.resolve(activeHandler(url, init)));
  getPublicKey = vi.fn<() => Promise<string>>();
  mockBtcProvider = mockBitcoinWalletProvider({ getPublicKey });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const text = (body: string, status = 200) => new Response(body, { status });

/** Runs `run` with the spoke switched to USER wallet mode, restoring the configured mode after. */
async function inUserMode<T>(run: () => Promise<T>): Promise<T> {
  const original = btcSpoke.walletMode;
  Object.defineProperty(btcSpoke, 'walletMode', { value: 'USER', configurable: true });
  try {
    return await run();
  } finally {
    Object.defineProperty(btcSpoke, 'walletMode', { value: original, configurable: true });
  }
}

describe('BitcoinSpokeService — constructor', () => {
  it('wires the per-chain rpcUrl, radfi provider and mainnet network, with walletMode defaulting to TRADING', async () => {
    const bitcoin = await import('bitcoinjs-lib');
    expect(btcSpoke).toBeInstanceOf(BitcoinSpokeService);
    expect(btcSpoke.getBtcNetwork(BTC)).toBe(bitcoin.networks.bitcoin);
    expect(btcSpoke.walletMode).toBe('TRADING');
    expect(btcSpoke.rpcUrl).toBe(BTC_RPC_URL);
    expect(btcSpoke.radfi).toBeDefined();
  });
});

describe('BitcoinSpokeService.fetchUTXOs', () => {
  it('fetches `{rpcUrl}/address/{addr}/utxo` and returns the JSON array, throwing when not ok', async () => {
    const utxos = [{ txid: 'aa', vout: 0, value: 1000, status: { confirmed: true } }];
    setFetch(url => {
      expect(url).toBe(`${BTC_RPC_URL}/address/${USER_ADDR}/utxo`);
      return json(utxos);
    });
    expect(await btcSpoke.fetchUTXOs(USER_ADDR)).toEqual(utxos);

    setFetch(() => new Response(null, { status: 500, statusText: 'Server Error' }));
    await expect(btcSpoke.fetchUTXOs(USER_ADDR)).rejects.toThrow(/Failed to fetch UTXOs/);
  });
});

describe('BitcoinSpokeService.fetchRawTransaction', () => {
  it('fetches `{rpcUrl}/tx/{txid}/hex` and returns the raw text, throwing when not ok', async () => {
    setFetch(url => {
      expect(url).toBe(`${BTC_RPC_URL}/tx/${TX_HASH}/hex`);
      return text('deadbeef');
    });
    expect(await btcSpoke.fetchRawTransaction(TX_HASH)).toBe('deadbeef');

    setFetch(() => new Response(null, { status: 404, statusText: 'Not Found' }));
    await expect(btcSpoke.fetchRawTransaction(TX_HASH)).rejects.toThrow(/Failed to fetch transaction/);
  });
});

describe('BitcoinSpokeService.getBalance', () => {
  it("sums UTXO values for native BTC (empty token, '0x', or 'BTC') and throws for other tokens", async () => {
    setFetch(() =>
      json([
        { txid: 'a', vout: 0, value: 100, status: { confirmed: true } },
        { txid: 'b', vout: 1, value: 250, status: { confirmed: false } },
      ]),
    );
    expect(await btcSpoke.getBalance('BTC', USER_ADDR)).toBe(350n);
    expect(await btcSpoke.getBalance('', USER_ADDR)).toBe(350n);
    expect(await btcSpoke.getBalance('0x', USER_ADDR)).toBe(350n);
    await expect(btcSpoke.getBalance('USDT', USER_ADDR)).rejects.toThrow(/not yet implemented/);
  });
});

describe('BitcoinSpokeService.getWalletBalance / getWalletBalances', () => {
  // Real config tokens, never synthesised: a fixture whose address exists in no token list would
  // classify itself as native and prove nothing about what production actually passes here.
  const BTC_TOKEN = btcConfig.supportedTokens.BTC as XToken;
  const BUSD_TOKEN = btcConfig.supportedTokens.BUSD as XToken;

  it("maps each token address to its balance: the user's UTXO sum for BTC, 0n for a Rune (not in the UTXO endpoint)", async () => {
    setFetch(url => {
      expect(url).toBe(`${BTC_RPC_URL}/address/${USER_ADDR}/utxo`);
      return json([
        { txid: 'a', vout: 0, value: 100, status: { confirmed: true } },
        { txid: 'b', vout: 1, value: 400, status: { confirmed: false } },
      ]);
    });
    const result = await btcSpoke.getWalletBalances({
      srcChainKey: BTC,
      srcAddress: USER_ADDR,
      tokens: [BTC_TOKEN, BUSD_TOKEN],
    });
    expect(result).toEqual({
      [BTC_TOKEN.address]: 500n,
      [BUSD_TOKEN.address]: 0n,
    });
  });
});

describe('BitcoinSpokeService.getFeeRateEstimate', () => {
  it('falls back to default (3) when the target is missing, the fetch is not ok, or the fetch throws', async () => {
    setFetch(() => json({ 1: 50 })); // no key 6
    expect(await btcSpoke.getFeeRateEstimate(6)).toBe(3);

    setFetch(() => new Response(null, { status: 500 }));
    expect(await btcSpoke.getFeeRateEstimate()).toBe(3);

    setFetch(() => {
      throw new Error('network down');
    });
    expect(await btcSpoke.getFeeRateEstimate()).toBe(3);
  });
});

describe('BitcoinSpokeService.estimateGas', () => {
  it('returns vsize × fee rate as a bigint', async () => {
    setFetch(() => json({ 6: 5 }));
    const result = await btcSpoke.estimateGas({
      chainKey: BTC,
      tx: {
        from: USER_ADDR as Hex,
        to: BTC_ASSET_MGR as Hex,
        value: 0n,
        // 5 bytes ('aabbccddee' → 5 bytes) × fee rate 5 = 25n
        data: 'aabbccddee',
      },
    });
    expect(result).toBe(25n);
  });

  it('throws when tx is a string (raw mode not supported here)', async () => {
    await expect(btcSpoke.estimateGas({ chainKey: BTC, tx: 'whatever' })).rejects.toThrow(/string tx not supported/);
  });
});

describe('BitcoinSpokeService.getDeposit', () => {
  it('sums UTXOs at the asset manager address', async () => {
    setFetch(url => {
      expect(url).toBe(`${BTC_RPC_URL}/address/${BTC_ASSET_MGR}/utxo`);
      return json([
        { txid: 'a', vout: 0, value: 1_000, status: { confirmed: true } },
        { txid: 'b', vout: 1, value: 500, status: { confirmed: true } },
      ]);
    });

    const result = await btcSpoke.getDeposit({
      srcChainKey: BTC,
      srcAddress: USER_ADDR,
      token: 'BTC',
    });
    expect(result).toBe(1_500n);
  });
});

describe('BitcoinSpokeService.getEffectiveWalletAddress / getTradingWalletAddress', () => {
  it('resolves the trading-wallet address in TRADING mode, and the personal address unchanged in USER mode', async () => {
    vi.spyOn(btcSpoke.radfi, 'getTradingWallet').mockResolvedValue({
      tradingAddress: TRADING_ADDR,
    } as never);

    expect(await btcSpoke.getEffectiveWalletAddress(USER_ADDR)).toBe(TRADING_ADDR);
    // getTradingWalletAddress always asks Bound Exchange, whatever the mode.
    expect(await btcSpoke.getTradingWalletAddress(USER_ADDR)).toBe(TRADING_ADDR);

    expect(await inUserMode(() => btcSpoke.getEffectiveWalletAddress(USER_ADDR))).toBe(USER_ADDR);
  });
});

describe('BitcoinSpokeService.getOnDemandRelayIdentity', () => {
  // The relay tracks an on-demand payload under `od:` + keccak256 of its ASCII payload_hex, not under the submitted
  // "withdraw".
  it('submits under "withdraw" and derives the poll id from keccak256 of the bare payload_hex chars', () => {
    const payloadHex = '7b22737263';
    const tx = JSON.stringify({ payload_hex: payloadHex, signature: 'AUBsig' });
    const expectedPollId = `od:${keccak256(stringToBytes(payloadHex)).slice(2)}`;

    const identity = btcSpoke.getOnDemandRelayIdentity(tx);

    expect(identity.srcTxHash).toBe('withdraw');
    expect(identity.data).toEqual({ payload_hex: payloadHex, signature: 'AUBsig' });
    expect(identity.pollTxHash).toBe(expectedPollId);
    // A 0x-prefixed payload_hex must hash the same bare-hex chars, or polling never matches the relay id.
    expect(btcSpoke.getOnDemandRelayIdentity(JSON.stringify({ payload_hex: `0x${payloadHex}` })).pollTxHash).toBe(
      expectedPollId,
    );
  });
});

describe('BitcoinSpokeService.encodeWithdrawalData', () => {
  const sendMessageParams = <Raw extends boolean>(
    overrides: Partial<SendMessageParams<typeof BTC, Raw>>,
  ): SendMessageParams<typeof BTC, Raw> & { walletMode?: 'USER' | 'TRADING' } =>
    ({
      srcAddress: USER_ADDR,
      srcChainKey: BTC,
      dstChainKey: SONIC,
      dstAddress: DST_ADDR,
      payload: '0xdeadbeef' as Hex,
      raw: false,
      walletProvider: mockBtcProvider,
      ...overrides,
    }) as SendMessageParams<typeof BTC, Raw> & { walletMode?: 'USER' | 'TRADING' };

  it('TRADING raw=true → substitutes srcAddress with trading address and returns JSON payload with no signature, as does sendMessage', async () => {
    vi.spyOn(btcSpoke.radfi, 'getTradingWallet').mockResolvedValue({
      tradingAddress: TRADING_ADDR,
    } as never);

    const result = await btcSpoke.encodeWithdrawalData(sendMessageParams<true>({ raw: true }));

    expect(typeof result).toBe('string');
    // Declared as a transaction, but Bitcoin returns the payload JSON as a string.
    const parsed = JSON.parse(result as unknown as string);
    expect(parsed).toHaveProperty('payload_hex');
    expect(typeof parsed.payload_hex).toBe('string');
    expect(parsed.signature).toBeUndefined();
    expect(parsed.public_key).toBeUndefined();
    const payloadJson = JSON.parse(Buffer.from(parsed.payload_hex, 'hex').toString());
    expect(payloadJson.src_address).toBe(TRADING_ADDR);

    const sent = await btcSpoke.sendMessage(sendMessageParams<true>({ raw: true }));
    expect(JSON.parse(sent as unknown as string)).toHaveProperty('payload_hex');
  });

  it('TRADING raw=false on P2WPKH (bc1q) and P2TR (bc1p) → signs via BIP322 (base64) and attaches the public key', async () => {
    // BIP322 signatures do not recover a public key, so it is sent alongside; Taproot keys cannot sign ECDSA.
    vi.spyOn(btcSpoke.radfi, 'getTradingWallet').mockResolvedValue({
      tradingAddress: TRADING_ADDR,
    } as never);
    vi.mocked(mockBtcProvider.signBip322Message).mockResolvedValue('EjQ=');
    getPublicKey.mockResolvedValue('02abcdef');

    for (const srcAddress of [USER_ADDR, TAPROOT_ADDR]) {
      const parsed = JSON.parse(
        (await btcSpoke.encodeWithdrawalData(
          sendMessageParams<false>({ raw: false, srcAddress }),
        )) as unknown as string,
      );
      expect(parsed.signature).toBe('EjQ='); // browser wallets return base64 — passed through
      expect(parsed.public_key).toBe('02abcdef');
      if (srcAddress === TAPROOT_ADDR) {
        // address_type travels inside payload_hex — the relay reads it to pick the verification scheme.
        expect(JSON.parse(Buffer.from(parsed.payload_hex, 'hex').toString()).address_type).toBe('P2TR');
      }
    }
    expect(mockBtcProvider.signBip322Message).toHaveBeenCalledTimes(2);
    expect(mockBtcProvider.signEcdsaMessage).not.toHaveBeenCalled();
  });

  it('TRADING raw=false on legacy P2PKH/P2SH → signs via ECDSA and attaches the public key', async () => {
    vi.spyOn(btcSpoke.radfi, 'getTradingWallet').mockResolvedValueOnce({
      tradingAddress: TRADING_ADDR,
    } as never);
    // 1A1z… is a P2PKH (legacy) address → ECDSA. A hex signature (private-key wallet) is encoded to base64.
    vi.mocked(mockBtcProvider.signEcdsaMessage).mockResolvedValueOnce('deadbeef');
    getPublicKey.mockResolvedValueOnce('02abcdef');

    const result = await btcSpoke.encodeWithdrawalData(
      sendMessageParams<false>({ raw: false, srcAddress: '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa' }),
    );

    const parsed = JSON.parse(result as unknown as string);
    expect(parsed.signature).toBe('3q2+7w=='); // hex "deadbeef" → base64
    expect(parsed.public_key).toBe('02abcdef');
    expect(mockBtcProvider.signEcdsaMessage).toHaveBeenCalledTimes(1);
    expect(mockBtcProvider.signBip322Message).not.toHaveBeenCalled();
  });

  it('TRADING throws on a getTradingWallet rejection or a provider without getPublicKey, never building an unverifiable payload', async () => {
    // Falling back to the personal address would emit a `src_address` that disagrees with the hub wallet the relay
    // targets.
    const tradingWallet = vi.spyOn(btcSpoke.radfi, 'getTradingWallet').mockRejectedValueOnce(new Error('radfi 503'));
    await expect(btcSpoke.encodeWithdrawalData(sendMessageParams<true>({ raw: true }))).rejects.toThrow('radfi 503');

    // BIP322 signatures are not public-key-recoverable, so a provider that cannot surface the public
    // key must fail loudly rather than emit a payload the relay can never verify.
    tradingWallet.mockResolvedValueOnce({ tradingAddress: TRADING_ADDR } as never);
    await expect(
      btcSpoke.encodeWithdrawalData(
        sendMessageParams<false>({ raw: false, walletProvider: mockBitcoinWalletProvider() }),
      ),
    ).rejects.toThrow('Wallet provider does not support getPublicKey');
  });
});

describe('BitcoinSpokeService.signAndSubmitRawTransaction', () => {
  // Client-side completion of the TRADING deposit: sign the Bound-built PSBT then have Bound
  // co-sign + broadcast. Mirrors the second half of deposit(raw:false).
  const RAW_TX = { from: USER_ADDR, to: BTC_ASSET_MGR, value: 50_000n, data: 'cHNidA==' };
  const RELAY = { address: HUB_WALLET, payload: '0x' as Hex };

  it('signs the PSBT (finalize=false) then submits to Bound, returning the broadcast txid', async () => {
    vi.mocked(mockBtcProvider.signTransaction).mockResolvedValue('signedhex');
    const sigSpy = vi.spyOn(btcSpoke.radfi, 'requestRadfiSignature').mockResolvedValue(TX_HASH as never);

    const result = await btcSpoke.signAndSubmitRawTransaction({
      rawTx: RAW_TX,
      walletProvider: mockBtcProvider,
      relayData: RELAY,
      accessToken: 'user-token',
    });

    expect(result).toBe(TX_HASH);
    expect(mockBtcProvider.signTransaction).toHaveBeenCalledWith('cHNidA==', false);
    expect(sigSpy).toHaveBeenCalledWith(
      expect.objectContaining({ userAddress: USER_ADDR, relayData: RELAY }),
      'user-token',
    );

    // Without an explicit access token, the radfi session token is used.
    await btcSpoke.signAndSubmitRawTransaction({ rawTx: RAW_TX, walletProvider: mockBtcProvider });
    expect(sigSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ userAddress: USER_ADDR }),
      btcSpoke.radfi.accessToken,
    );
  });

  it('refuses USER wallet mode and a raw tx missing data/from (Bitcoin is not schema-validated) before signing', async () => {
    const sigSpy = vi.spyOn(btcSpoke.radfi, 'requestRadfiSignature');

    await expect(
      inUserMode(() => btcSpoke.signAndSubmitRawTransaction({ rawTx: RAW_TX, walletProvider: mockBtcProvider })),
    ).rejects.toThrow(/requires TRADING wallet mode/);
    await expect(
      btcSpoke.signAndSubmitRawTransaction({
        rawTx: { from: USER_ADDR, to: BTC_ASSET_MGR, value: 50_000n, data: '' },
        walletProvider: mockBtcProvider,
      }),
    ).rejects.toThrow(/rawTx\.data \(PSBT\) and rawTx\.from are required/);

    expect(mockBtcProvider.signTransaction).not.toHaveBeenCalled();
    expect(sigSpy).not.toHaveBeenCalled();
  });
});

describe('BitcoinSpokeService.deposit', () => {
  it('TRADING returns the base64 PSBT unsigned when raw, else signs it and returns the Bound-broadcast txid', async () => {
    vi.spyOn(btcSpoke.radfi, 'createWithdrawTransaction').mockResolvedValue({ base64Psbt: 'cHNidA==' } as never);
    const sigSpy = vi.spyOn(btcSpoke.radfi, 'requestRadfiSignature').mockResolvedValueOnce(TX_HASH as never);
    vi.mocked(mockBtcProvider.signTransaction).mockResolvedValueOnce('signedhex');
    // The SUT identifies tokens by `address`, not symbol. BTC's address is '0:0'.
    const BTC_TOKEN = btcConfig.supportedTokens.BTC.address;
    const base = { srcChainKey: BTC, srcAddress: USER_ADDR, to: HUB_WALLET, token: BTC_TOKEN, amount: 50_000n };

    const rawTx = await btcSpoke.deposit<true>({ ...base, data: '0x' as Hex, raw: true });
    expect(rawTx).toMatchObject({ from: USER_ADDR, to: BTC_ASSET_MGR, value: 50_000n, data: 'cHNidA==' });
    expect(mockBtcProvider.signTransaction).not.toHaveBeenCalled();
    expect(sigSpy).not.toHaveBeenCalled();

    const result = await btcSpoke.deposit({ ...base, data: '0x' as Hex, raw: false, walletProvider: mockBtcProvider });
    expect(result).toBe(TX_HASH);
    expect(mockBtcProvider.signTransaction).toHaveBeenCalledWith('cHNidA==', false);
    // relayData ({ hub wallet address, full payload }) is forwarded so Bound Exchange can
    // auto-resubmit a stuck relay: address === deposit `to`, payload === deposit `data`.
    expect(sigSpy).toHaveBeenCalledWith(
      expect.objectContaining({ relayData: { address: HUB_WALLET, payload: '0x' } }),
      expect.anything(),
    );
  });

  it('refuses an unsupported token, raw mode outside TRADING, and a USER deposit whose UTXOs are all mempool-spent', async () => {
    const base = { srcChainKey: BTC, srcAddress: USER_ADDR, to: HUB_WALLET, amount: 50_000n, data: '0x' as Hex };
    await expect(btcSpoke.deposit<true>({ ...base, token: 'NOT_A_TOKEN', raw: true })).rejects.toThrow(
      /Unsupported token/,
    );
    await expect(inUserMode(() => btcSpoke.deposit<true>({ ...base, token: 'BTC', raw: true }))).rejects.toThrow(
      /Raw mode is not supported/,
    );

    // fetchMempoolSpentOutpoints returns both UTXOs as spent — the filter leaves nothing.
    setFetch(url => {
      if (url.endsWith('/utxo')) {
        return json([
          { txid: 'aa', vout: 0, value: 30_000, status: { confirmed: true } },
          { txid: 'bb', vout: 1, value: 30_000, status: { confirmed: true } },
        ]);
      }
      if (url.endsWith('/txs/mempool')) {
        return json([
          {
            vin: [
              { txid: 'aa', vout: 0 },
              { txid: 'bb', vout: 1 },
            ],
          },
        ]);
      }
      return new Response(null, { status: 404 });
    });
    await expect(
      inUserMode(() => btcSpoke.deposit({ ...base, token: 'BTC', raw: false, walletProvider: mockBtcProvider })),
    ).rejects.toThrow(/No UTXOs available/);
  });

  it('USER mode drops mempool-spent UTXOs before building the PSBT, and keeps them all when the mempool endpoint is down', async () => {
    // buildDepositPsbt is stubbed to prevent real PSBT construction; its 7th argument is the UTXO set.
    const rows = [
      {
        label: "only 'aa:0' is spent in the mempool",
        utxos: [
          { txid: 'aa', vout: 0, value: 30_000, status: { confirmed: true } },
          { txid: 'bb', vout: 1, value: 30_000, status: { confirmed: true } },
        ],
        mempool: () => json([{ vin: [{ txid: 'aa', vout: 0 }] }]),
        kept: { txid: 'bb', vout: 1 },
      },
      {
        // fetchMempoolSpentOutpoints returns an empty Set when the endpoint is unavailable — the
        // deposit must not be blocked by a mempool API outage.
        label: 'mempool endpoint down (503)',
        utxos: [{ txid: 'cc', vout: 0, value: 80_000, status: { confirmed: true } }],
        mempool: () => new Response(null, { status: 503 }),
        kept: { txid: 'cc', vout: 0 },
      },
    ];
    const BTC_TOKEN = btcConfig.supportedTokens.BTC.address;

    for (const row of rows) {
      setFetch(url => {
        if (url.endsWith('/utxo')) return json(row.utxos);
        if (url.endsWith('/txs/mempool')) return row.mempool();
        return new Response(null, { status: 404 });
      });
      const buildSpy = vi.spyOn(btcSpoke, 'buildDepositPsbt').mockResolvedValueOnce({ data: 'fakePsbt' } as never);
      vi.spyOn(btcSpoke, 'signAndBroadcastTransaction').mockResolvedValueOnce(TX_HASH);

      await inUserMode(() =>
        btcSpoke.deposit({
          srcChainKey: BTC,
          srcAddress: USER_ADDR,
          to: HUB_WALLET,
          token: BTC_TOKEN,
          amount: 20_000n,
          data: '0x' as Hex,
          raw: false,
          walletProvider: mockBtcProvider,
        }),
      );
      const receivedUtxos = buildSpy.mock.calls[0]?.[6];
      invariant(receivedUtxos, `${row.label}: buildDepositPsbt was not called`);
      expect(receivedUtxos, row.label).toHaveLength(1);
      expect(receivedUtxos[0], row.label).toMatchObject(row.kept);
      buildSpy.mockRestore();
    }
  });
});

describe('BitcoinSpokeService — USER deposits, against the outputs of @sodax/sdk 2.4.0', () => {
  const { P2PKH, P2SH, P2WPKH } = v2.deposits;

  it.each(
    Object.entries(v2.deposits),
  )('%s: builds the same PSBT, as a Psbt of the shared bitcoinjs-lib', async (_, row) => {
    const { Psbt } = await import('bitcoinjs-lib');
    setFetch(url => (url.endsWith(`/tx/${row.txid}/hex`) ? text(row.fundingTx) : new Response(null, { status: 404 })));
    getPublicKey.mockResolvedValue(row.publicKey);
    vi.spyOn(mockBtcProvider, 'getWalletAddress').mockResolvedValue(row.address);

    const utxos = [{ txid: row.txid, vout: 0, value: 100_000, status: { confirmed: true } }];
    const token = btcConfig.supportedTokens.BTC.address;
    const psbt = await btcSpoke.buildDepositPsbt(row.address, mockBtcProvider, BTC, token, 20_000n, '0xabcdef', utxos);

    expect(psbt).toBeInstanceOf(Psbt);
    expect(psbt.toBase64()).toBe(row.psbt);
  });

  it.each(Object.entries({ P2PKH, P2SH, P2WPKH }))('%s: broadcasts the same transaction', async (_, row) => {
    const { Psbt } = await import('bitcoinjs-lib');
    const signTransaction = vi.spyOn(mockBtcProvider, 'signTransaction').mockResolvedValue(row.signedPsbt);
    const broadcast: unknown[] = [];
    setFetch((_url, init) => {
      broadcast.push(init?.body);
      return text(TX_HASH);
    });

    expect(await btcSpoke.signAndBroadcastTransaction(Psbt.fromBase64(row.psbt), mockBtcProvider)).toBe(TX_HASH);
    expect(signTransaction).toHaveBeenCalledWith(row.psbt, false);
    expect(broadcast).toEqual([row.broadcast]);
  });
});

describe('BitcoinSpokeService.waitForTransactionReceipt', () => {
  it('confirmed tx → status:success with the JSON receipt, recovering from a transient throw on the next poll', async () => {
    const receipt = { txid: TX_HASH, status: { confirmed: true, block_height: 800_000 } };
    let calls = 0;
    setFetch(() => {
      calls++;
      if (calls === 1) throw new Error('connection refused');
      return json(receipt);
    });

    const result = await btcSpoke.waitForTransactionReceipt({
      chainKey: BTC,
      txHash: TX_HASH,
      pollingIntervalMs: 1,
      maxTimeoutMs: 1000,
    });

    const receiptResult = expectOk(result);
    if (receiptResult.status !== 'success') throw new Error('expected success');
    expect(receiptResult.receipt).toEqual(receipt);
    expect(sleepSpy).toHaveBeenCalled();
  });

  it('persistent 404 until deadline → status:timeout, sleeping the caller-supplied pollingIntervalMs between polls', async () => {
    setFetch(() => new Response(null, { status: 404 }));

    const result = await btcSpoke.waitForTransactionReceipt({
      chainKey: BTC,
      txHash: TX_HASH,
      pollingIntervalMs: 7,
      maxTimeoutMs: 1,
    });

    const receiptResult = expectOk(result);
    expect(receiptResult.status).toBe('timeout');
    if (receiptResult.status !== 'timeout') return;
    expect(receiptResult.error.message).toContain(TX_HASH);
    expect(sleepSpy).toHaveBeenCalledWith(7);
  });
});
