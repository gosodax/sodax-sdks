/** The account must be ed25519: a secp256k1 one can deposit and then never withdraw. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isIndeterminateOutcomeError, type XrpUnsignedTransaction, type XrpUnsignedTrustSet } from '@sodax/types';
import { generateSeed } from 'ripple-keypairs';
import { decode } from 'xrpl';
import { XrpWalletProvider, isGemWalletXrpWalletConfig, isPrivateKeyXrpWalletConfig } from './XrpWalletProvider.js';
import type { GemWalletLike } from './types.js';
import v2Outputs from './v2-outputs.fixture.json' with { type: 'json' };

// 16 bytes of seed entropy — the provider derives a deterministic ed25519 account from this.
const PRIVATE_KEY = `0x${'11'.repeat(16)}`;
// PRIVATE_KEY's account, from ripple-keypairs' own derivation rather than the provider's.
const PRIVATE_KEY_ADDRESS = 'raJ8s1YsReiYm53wEvZnnq2wveTDaEaSL4';
const ENTROPY = Uint8Array.from(Buffer.from('11'.repeat(16), 'hex'));
const HASH = `0x${'ab'.repeat(32)}` as const;
const TX_HASH = 'A'.repeat(64);
const GEM_ADDRESS = 'rBTwLga3i2gz3doX6Gva3MgEV8ZCD8jjah';

const payment: XrpUnsignedTransaction = {
  TransactionType: 'Payment',
  Account: GEM_ADDRESS,
  Destination: 'rbtWzBnJB84fKuVCg2qbKKX4EUtCWVik7',
  Amount: '20000000',
  Memos: [{ Memo: { MemoData: 'DEADBEEF' } }],
};

const trustSet: XrpUnsignedTrustSet = {
  TransactionType: 'TrustSet',
  Account: GEM_ADDRESS,
  LimitAmount: { currency: 'USD', issuer: 'rbtWzBnJB84fKuVCg2qbKKX4EUtCWVik7', value: '1000000' },
  Flags: 0x00020000,
};

type Call = { method: string; params: Record<string, unknown> };

let calls: Call[];

function stubRippled(overrides: Record<string, unknown> = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: { body: string }) => {
      const { method, params } = JSON.parse(init.body) as { method: string; params: [Record<string, unknown>] };
      calls.push({ method, params: params[0] });

      const responses: Record<string, unknown> = {
        account_info: { account_data: { Sequence: 77 } },
        ledger_current: { ledger_current_index: 1000 },
        fee: { drops: { open_ledger_fee: '15' } },
        tx: { hash: TX_HASH, validated: true, meta: { TransactionResult: 'tesSUCCESS' } },
        ...overrides,
      };

      // Only `ok` and `json()` are read, so a partial stands in for the full fetch Response.
      return { ok: true, json: async () => ({ result: responses[method] ?? {} }) } as unknown as Response;
    }),
  );
}

function gemWallet(overrides: Partial<GemWalletLike> = {}): GemWalletLike {
  return {
    getNetwork: vi.fn(async () => ({ result: { chain: 'XRPL', network: 'Mainnet' } })),
    getAddress: vi.fn(async () => ({ result: { address: GEM_ADDRESS } })),
    getPublicKey: vi.fn(async () => ({ result: { publicKey: `ED${'11'.repeat(32)}` } })),
    signMessage: vi.fn(async () => ({ result: { signedMessage: 'CD'.repeat(64) } })),
    submitTransaction: vi.fn(async () => ({ result: { hash: TX_HASH } })),
    ...overrides,
  };
}

const rawKeyProvider = () => new XrpWalletProvider({ privateKey: PRIVATE_KEY });

beforeEach(() => {
  calls = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('XrpWalletProvider — configuration', () => {
  it('selects the mode by config shape and rejects anything else', () => {
    expect(isPrivateKeyXrpWalletConfig({ privateKey: PRIVATE_KEY })).toBe(true);
    expect(isGemWalletXrpWalletConfig({ privateKey: PRIVATE_KEY })).toBe(false);
    expect(isGemWalletXrpWalletConfig({ gemWallet: gemWallet() })).toBe(true);
    expect(() => new XrpWalletProvider({} as never)).toThrow(/Invalid XRPL wallet configuration/);
  });

  it('prefers an explicit endpoint over defaults.rpcUrl', async () => {
    stubRippled();
    await new XrpWalletProvider({
      privateKey: PRIVATE_KEY,
      endpoint: 'https://custom.example/rpc',
      defaults: { rpcUrl: 'https://defaults.example/rpc' },
    }).waitForTransactionReceipt(TX_HASH);
    await new XrpWalletProvider({
      privateKey: PRIVATE_KEY,
      defaults: { rpcUrl: 'https://d.example/rpc' },
    }).waitForTransactionReceipt(TX_HASH);

    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual([
      'https://custom.example/rpc',
      'https://d.example/rpc',
    ]);
  });
});

describe('XrpWalletProvider — identity', () => {
  it('derives the same ed25519 account from hex entropy, with or without 0x, and from its family seed', async () => {
    const seed = generateSeed({ entropy: ENTROPY, algorithm: 'ed25519' });

    // A secp256k1 account has no supported withdraw scheme, so the algorithm is not left to chance.
    expect(await rawKeyProvider().getPublicKey()).toMatch(/^0xed[0-9a-f]{64}$/);
    expect(await rawKeyProvider().getWalletAddress()).toBe(PRIVATE_KEY_ADDRESS);
    expect(await new XrpWalletProvider({ privateKey: '11'.repeat(16) }).getWalletAddress()).toBe(PRIVATE_KEY_ADDRESS);
    expect(await new XrpWalletProvider({ privateKey: seed }).getWalletAddress()).toBe(PRIVATE_KEY_ADDRESS);
  });

  it('refuses an unusable private key without echoing any of it', () => {
    // Only 16 bytes are read, so a 32-byte key would sign for an account its owner does not expect.
    const longKey = `0x${'11'.repeat(16)}${'22'.repeat(16)}`;
    expect(() => new XrpWalletProvider({ privateKey: longKey })).toThrow(
      /16 bytes of seed entropy as hex, got 64 hex characters/,
    );
    expect(() => new XrpWalletProvider({ privateKey: longKey })).not.toThrow(/2222/);

    // 'l' is outside XRPL's base58 alphabet, and the decoder's own error would name it.
    expect(() => new XrpWalletProvider({ privateKey: `sEd${'l'.repeat(26)}` })).toThrow(
      /^XRPL privateKey is not a valid family seed$/,
    );

    // A secp256k1 account could deposit but never withdraw.
    const secpSeed = generateSeed({ entropy: ENTROPY, algorithm: 'ecdsa-secp256k1' });
    expect(() => new XrpWalletProvider({ privateKey: secpSeed })).toThrow(/secp256k1/);
  });

  it('resolves the GemWallet address from the connection, then getAddress(), and reports a disconnected wallet', async () => {
    const gem = gemWallet();
    expect(await new XrpWalletProvider({ gemWallet: gem, address: GEM_ADDRESS }).getWalletAddress()).toBe(GEM_ADDRESS);
    expect(gem.getAddress).not.toHaveBeenCalled();

    expect(await new XrpWalletProvider({ gemWallet: gem }).getWalletAddress()).toBe(GEM_ADDRESS);
    expect(gem.getAddress).toHaveBeenCalledOnce();

    const disconnected = new XrpWalletProvider({ gemWallet: gemWallet({ getAddress: vi.fn(async () => ({})) }) });
    await expect(disconnected.getWalletAddress()).rejects.toThrow(/not connected/);
  });

  it('normalises a GemWallet ed25519 public key and refuses a missing or secp256k1 one up front', async () => {
    expect(await new XrpWalletProvider({ gemWallet: gemWallet() }).getPublicKey()).toBe(`0xed${'11'.repeat(32)}`);

    // This account can deposit but could never withdraw — failing here says why.
    const secp = new XrpWalletProvider({
      gemWallet: gemWallet({ getPublicKey: vi.fn(async () => ({ result: { publicKey: `03${'22'.repeat(32)}` } })) }),
    });
    await expect(secp.getPublicKey()).rejects.toThrow(/not ed25519/);

    const missing = new XrpWalletProvider({ gemWallet: gemWallet({ getPublicKey: vi.fn(async () => ({})) }) });
    await expect(missing.getPublicKey()).rejects.toThrow(/no public key/);
  });
});

describe('XrpWalletProvider.signMessage', () => {
  it('raw key: produces a deterministic raw 64-byte ed25519 signature over the hash, with no envelope', async () => {
    const signature = await rawKeyProvider().signMessage(HASH);

    // Scheme 3 signs the hash bytes themselves — a prefix or TIP-191-style wrapper breaks verification.
    expect(signature).toMatch(/^0x[0-9a-f]{128}$/);
    expect(await rawKeyProvider().signMessage(HASH)).toBe(signature);
  });

  it('GemWallet: hands over the bare hash flagged as hex, lowercases the result and refuses an empty one', async () => {
    const gem = gemWallet();
    const signature = await new XrpWalletProvider({ gemWallet: gem, address: GEM_ADDRESS }).signMessage(HASH);

    // Without `isHex` GemWallet signs the 64-character text, which scheme 3 does not verify.
    expect(gem.signMessage).toHaveBeenCalledWith(HASH.slice(2).toUpperCase(), true);
    expect(signature).toBe(`0x${'cd'.repeat(64)}`);

    const unsigned = new XrpWalletProvider({
      gemWallet: gemWallet({ signMessage: vi.fn(async () => ({ result: {} })) }),
      address: GEM_ADDRESS,
    });
    await expect(unsigned.signMessage(HASH)).rejects.toThrow(/no signature/);
  });
});

describe('XrpWalletProvider.signTransaction — raw key', () => {
  it('autofills Sequence (queued-inclusive), Fee and a LastLedgerSequence window from the node', async () => {
    stubRippled();
    const provider = rawKeyProvider();
    const account = await provider.getWalletAddress();

    const signed = await provider.signTransaction({ ...payment, Account: account });

    expect(signed.tx_blob).toMatch(/^[0-9A-F]+$/);
    expect(signed.hash).toBeTruthy();
    expect(calls.map(c => c.method).sort()).toEqual(['account_info', 'fee', 'ledger_current']);
    // The current ledger's Sequence counts transactions still queued for the account.
    expect(calls.find(c => c.method === 'account_info')?.params).toMatchObject({ account, ledger_index: 'current' });
    // Twenty ledgers past the node's current one, so a stalled submit expires.
    expect(decode(signed.tx_blob)).toMatchObject({ LastLedgerSequence: 1020, Sequence: 77, Fee: '15' });
  });

  it('falls back to the minimum fee when the node reports no open-ledger fee', async () => {
    stubRippled({ fee: { drops: {} } });
    const provider = rawKeyProvider();

    const signed = await provider.signTransaction({ ...payment, Account: await provider.getWalletAddress() });

    expect(decode(signed.tx_blob)).toMatchObject({ Fee: '12' });
  });

  it('does not overwrite fields the caller pinned', async () => {
    stubRippled();
    const provider = rawKeyProvider();

    const signed = await provider.signTransaction({
      ...payment,
      Account: await provider.getWalletAddress(),
      Sequence: 5,
      Fee: '20',
      LastLedgerSequence: 9999,
    });

    expect(decode(signed.tx_blob)).toMatchObject({ Sequence: 5, Fee: '20', LastLedgerSequence: 9999 });
  });
});

describe('XrpWalletProvider.signTransaction — GemWallet', () => {
  // GemWallet also serves test networks and the Xahau ledger, where a deposit pays a reserve the relay never watches.
  it('refuses to submit unless the wallet confirms the XRPL Mainnet', async () => {
    const cases = [
      {
        getNetwork: vi.fn(async () => ({ result: { chain: 'XAHAU', network: 'Mainnet' } })),
        error: /switch it to the XRPL Mainnet/,
      },
      { getNetwork: undefined, error: /did not confirm/ },
      { getNetwork: async () => ({ result: { chain: 'XRPL' } }), error: /did not confirm/ },
    ];
    for (const { getNetwork, error } of cases) {
      const gem = gemWallet({ getNetwork });
      const provider = new XrpWalletProvider({ gemWallet: gem, address: GEM_ADDRESS });

      await expect(provider.signTransaction(payment)).rejects.toThrow(error);
      expect(gem.submitTransaction).not.toHaveBeenCalled();
    }
  });

  it('submits the transaction unpinned through the wallet and returns the hash with no blob', async () => {
    const gem = gemWallet();
    const provider = new XrpWalletProvider({ gemWallet: gem, address: GEM_ADDRESS });

    const signed = await provider.signTransaction(payment);

    // GemWallet submits as well as signs and rejects a pinned Sequence/Fee/LastLedgerSequence.
    expect(signed).toEqual({ tx_blob: '', hash: TX_HASH });
    expect(gem.submitTransaction).toHaveBeenCalledWith({ transaction: payment });
    const submitted = vi.mocked(gem.submitTransaction).mock.calls[0]?.[0].transaction;
    expect(submitted).not.toHaveProperty('Sequence');
    expect(submitted).not.toHaveProperty('Fee');
    expect(submitted).not.toHaveProperty('LastLedgerSequence');
    expect(calls).toHaveLength(0);
  });

  it('exposes a typed recovery handle when GemWallet returns no hash or the submit throws', async () => {
    const reply = { type: 'response', result: {} } as const;
    const hashless = gemWallet({ submitTransaction: vi.fn(async () => reply) });
    const tx = { ...payment, Memos: [{ Memo: { MemoData: 'ABCD' } }] };

    const error = await new XrpWalletProvider({ gemWallet: hashless, address: GEM_ADDRESS })
      .signTransaction(tx)
      .catch((cause: unknown) => cause);

    expect(isIndeterminateOutcomeError(error)).toBe(true);
    expect(error).toMatchObject({
      recovery: {
        kind: 'xrp-payment',
        account: tx.Account,
        destination: tx.Destination,
        amount: tx.Amount,
        memo: 'ABCD',
        attemptedAtMs: expect.any(Number),
      },
      cause: reply,
    });
    expect(hashless.submitTransaction).toHaveBeenCalledOnce();

    const cause = new Error('wallet transport closed');
    const throwing = gemWallet({ submitTransaction: vi.fn().mockRejectedValue(cause) });
    const thrown = await new XrpWalletProvider({ gemWallet: throwing, address: GEM_ADDRESS })
      .signTransaction(payment)
      .catch((failure: unknown) => failure);
    expect(isIndeterminateOutcomeError(thrown)).toBe(true);
    expect(thrown).toMatchObject({
      recovery: { kind: 'xrp-payment', account: payment.Account, destination: payment.Destination },
      cause,
    });
  });

  it('preserves an explicit GemWallet rejection as a definite failure', async () => {
    const gem = gemWallet({ submitTransaction: vi.fn(async () => ({ type: 'reject' as const })) });
    const provider = new XrpWalletProvider({ gemWallet: gem, address: GEM_ADDRESS });

    const error = await provider.signTransaction(payment).catch((cause: unknown) => cause);

    expect(isIndeterminateOutcomeError(error)).toBe(false);
    expect(error).toMatchObject({ message: expect.stringContaining('rejected by the user') });
  });
});

describe('XrpWalletProvider.signTrustSet', () => {
  it('signs a TrustSet locally with autofilled fields on the raw-key path', async () => {
    stubRippled();
    const provider = rawKeyProvider();

    const signed = await provider.signTrustSet({ ...trustSet, Account: await provider.getWalletAddress() });

    expect(decode(signed.tx_blob)).toMatchObject({
      TransactionType: 'TrustSet',
      LimitAmount: trustSet.LimitAmount,
      Flags: 0x00020000,
      Sequence: 77,
      Fee: '15',
      LastLedgerSequence: 1020,
    });
  });

  it("submits through the adapter's submitTrustSet, keeping a class-based adapter's `this`", async () => {
    class Adapter {
      private readonly hash = TX_HASH;
      getNetwork = async () => ({ result: { chain: 'XRPL', network: 'Mainnet' } });
      getAddress = async () => ({ result: { address: GEM_ADDRESS } });
      getPublicKey = async () => ({ result: { publicKey: `ED${'11'.repeat(32)}` } });
      signMessage = async () => ({ result: { signedMessage: 'CD'.repeat(64) } });
      submitTransaction = vi.fn(async () => ({ result: { hash: this.hash } }));
      async submitTrustSet() {
        return { result: { hash: this.hash } };
      }
    }
    const adapter = new Adapter();
    const submitTrustSet = vi.spyOn(adapter, 'submitTrustSet');
    const provider = new XrpWalletProvider({ gemWallet: adapter, address: GEM_ADDRESS });

    expect(await provider.signTrustSet(trustSet)).toEqual({ tx_blob: '', hash: TX_HASH });
    expect(submitTrustSet).toHaveBeenCalledWith({ transaction: trustSet });
    expect(adapter.submitTransaction).not.toHaveBeenCalled();
  });

  it('refuses to submit while GemWallet is on another network', async () => {
    const submitTrustSet = vi.fn(async () => ({ result: { hash: TX_HASH } }));
    const gem = gemWallet({
      submitTrustSet,
      getNetwork: vi.fn(async () => ({ result: { chain: 'XRPL', network: 'Testnet' } })),
    });
    const provider = new XrpWalletProvider({ gemWallet: gem, address: GEM_ADDRESS });

    await expect(provider.signTrustSet(trustSet)).rejects.toThrow(/switch it to the XRPL Mainnet/);
    expect(submitTrustSet).not.toHaveBeenCalled();
  });

  it('refuses before submitting when GemWallet has switched to another account', async () => {
    const submitTrustSet = vi.fn(async () => ({ result: { hash: TX_HASH } }));
    const gem = gemWallet({
      submitTrustSet,
      getAddress: vi.fn(async () => ({ result: { address: 'rbtWzBnJB84fKuVCg2qbKKX4EUtCWVik7' } })),
    });
    const provider = new XrpWalletProvider({ gemWallet: gem, address: GEM_ADDRESS });

    await expect(provider.signTrustSet(trustSet)).rejects.toThrow(/switch it before adding the trustline/);
    expect(submitTrustSet).not.toHaveBeenCalled();
  });

  it('reports an adapter without submitTrustSet instead of sending the TrustSet as a Payment', async () => {
    const gem = gemWallet();
    const provider = new XrpWalletProvider({ gemWallet: gem, address: GEM_ADDRESS });

    await expect(provider.signTrustSet(trustSet)).rejects.toThrow(/no submitTrustSet/);
    expect(gem.submitTransaction).not.toHaveBeenCalled();
  });

  it('treats a rejection as definite, and a hashless reply or a thrown submit as indeterminate', async () => {
    const rejecting = new XrpWalletProvider({
      gemWallet: gemWallet({ submitTrustSet: vi.fn(async () => ({ type: 'reject' as const })) }),
      address: GEM_ADDRESS,
    });
    const rejection = await rejecting.signTrustSet(trustSet).catch((cause: unknown) => cause);
    expect(isIndeterminateOutcomeError(rejection)).toBe(false);
    expect(rejection).toMatchObject({ message: expect.stringContaining('rejected by the user') });

    const hashless = new XrpWalletProvider({
      gemWallet: gemWallet({ submitTrustSet: vi.fn(async () => ({ result: {} })) }),
      address: GEM_ADDRESS,
    });
    const error = await hashless.signTrustSet(trustSet).catch((cause: unknown) => cause);
    expect(isIndeterminateOutcomeError(error)).toBe(true);
    expect(error).toMatchObject({ message: expect.stringContaining('no TrustSet hash') });

    // The TrustSet may have been sent before the port closed.
    const throwing = new XrpWalletProvider({
      gemWallet: gemWallet({ submitTrustSet: vi.fn(async () => Promise.reject(new Error('port closed'))) }),
      address: GEM_ADDRESS,
    });
    const thrown = await throwing.signTrustSet(trustSet).catch((cause: unknown) => cause);
    expect(isIndeterminateOutcomeError(thrown)).toBe(true);
  });
});

describe('XrpWalletProvider.waitForTransactionReceipt', () => {
  it('queries rippled with the bare uppercase hash and returns the validated receipt', async () => {
    stubRippled();

    const receipt = await rawKeyProvider().waitForTransactionReceipt(`0x${TX_HASH.toLowerCase()}`);

    expect(calls[0]?.params).toMatchObject({ transaction: TX_HASH, binary: false });
    expect(receipt).toMatchObject({ hash: TX_HASH, validated: true });
  });

  it('keeps polling past an unvalidated result and a txnNotFound error', async () => {
    vi.useFakeTimers();
    let attempt = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        attempt++;
        // First a poll error, then an unvalidated result — neither is terminal.
        const result =
          attempt === 1
            ? { error: 'txnNotFound' }
            : attempt === 2
              ? { hash: TX_HASH, validated: false }
              : { hash: TX_HASH, validated: true };
        // Only `ok` and `json()` are read, so a partial stands in for the full fetch Response.
        return { ok: true, json: async () => ({ result }) } as unknown as Response;
      }),
    );

    const pending = rawKeyProvider().waitForTransactionReceipt(TX_HASH);
    await vi.advanceTimersByTimeAsync(6000);

    await expect(pending).resolves.toMatchObject({ validated: true });
    expect(attempt).toBe(3);
    vi.useRealTimers();
  });

  it('treats a node error as a non-terminal poll failure and gives up at the deadline', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503 }) as never),
    );

    // A node that 503s may recover on the next poll, so the wait runs its course instead of
    // reporting a transient outage as a failed transaction.
    const pending = rawKeyProvider().waitForTransactionReceipt(TX_HASH);
    const assertion = expect(pending).rejects.toThrow(/not validated in time/);
    await vi.advanceTimersByTimeAsync(70_000);

    await assertion;
    vi.useRealTimers();
  });

  it('bounds a stalled response body by the receipt wall-clock budget', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init: RequestInit) => {
          const body = new ReadableStream({
            start(controller) {
              init.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
            },
          });
          return new Response(body);
        }),
      );
      let elapsed: number | undefined;
      const start = Date.now();
      const pending = rawKeyProvider()
        .waitForTransactionReceipt(TX_HASH)
        .catch((error: unknown) => {
          elapsed = Date.now() - start;
          return error;
        });
      await vi.advanceTimersByTimeAsync(62_000);
      expect(elapsed).toBeDefined();
      expect(elapsed).toBeLessThanOrEqual(62_000);
      expect(await pending).toEqual(
        expect.objectContaining({ message: expect.stringMatching(/not validated in time/) }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('XrpWalletProvider matches the published v2', () => {
  it('gives the same account and signs messages and transactions to the same bytes', async () => {
    stubRippled();
    const provider = rawKeyProvider();
    const Account = await provider.getWalletAddress();
    const deposit = { ...payment, Account };
    const Amount = { currency: 'USD', issuer: trustSet.LimitAmount.issuer, value: '12.50' };

    expect({
      source: v2Outputs.source,
      address: Account,
      publicKey: await provider.getPublicKey(),
      messageSignature: await provider.signMessage(HASH),
      payment: await provider.signTransaction({ ...deposit, Destination: GEM_ADDRESS }),
      tokenPayment: await provider.signTransaction({ ...deposit, Destination: GEM_ADDRESS, Amount }),
      trustSet: await provider.signTrustSet({ ...trustSet, Account }),
    }).toEqual(v2Outputs);
  });
});
