import { Buffer } from 'buffer';
import { deriveKeypair, generateSeed, sign } from 'ripple-keypairs';
import { Wallet } from 'xrpl';
import {
  IndeterminateOutcomeError,
  type IXrpWalletProvider,
  type XrpPaymentRecovery,
  type XrpRawTransactionReceipt,
  type XrpSignedTransaction,
  type XrpUnsignedTransaction,
  type XrpUnsignedTrustSet,
} from '@sodax/types';
import { BaseWalletProvider } from '../BaseWalletProvider.js';
import type {
  GemWalletLike,
  GemWalletXrpWalletConfig,
  PrivateKeyXrpWalletConfig,
  XrpWalletConfig,
  XrpWalletDefaults,
} from './types.js';

const XRP_RPC_TIMEOUT_MS = 15_000;
const XRP_RECEIPT_TIMEOUT_MS = 60_000;
const XRP_POLL_INTERVAL_MS = 2_000;

const DEFAULT_RPC = 'https://xrplcluster.com';

export function isPrivateKeyXrpWalletConfig(config: XrpWalletConfig): config is PrivateKeyXrpWalletConfig {
  return 'privateKey' in config;
}

export function isGemWalletXrpWalletConfig(config: XrpWalletConfig): config is GemWalletXrpWalletConfig {
  return 'gemWallet' in config;
}

/**
 * A local wallet from an XRPL family seed (`sEd…`) or 16 bytes of seed entropy as hex. Anything else is
 * refused rather than read: seed derivation keeps only the first 16 bytes, so a longer value would sign for
 * an account other than the one its owner expects. The secret never appears in an error.
 */
function walletFromSecret(secret: string): Wallet {
  let wallet: Wallet;
  if (secret.startsWith('s')) {
    let keypair: { publicKey: string; privateKey: string };
    try {
      // Not `Wallet.fromSeed`: it derives ed25519 whatever the seed encodes, i.e. another account.
      keypair = deriveKeypair(secret);
    } catch {
      // The decoder's own message quotes the offending character of the seed.
      throw new Error('XRPL privateKey is not a valid family seed');
    }
    wallet = new Wallet(keypair.publicKey, keypair.privateKey);
  } else {
    const hex = secret.replace(/^0x/i, '');
    if (!/^[0-9a-fA-F]{32}$/.test(hex)) {
      throw new Error(
        `XRPL privateKey must be a family seed (s…) or 16 bytes of seed entropy as hex, got ${hex.length} hex characters — a 32-byte value used to be read as its first 16 bytes, so pass those to keep the same account`,
      );
    }
    // Node cannot detect xrpl's CommonJS `ECDSA` as a named ESM export, so importing it fails at load.
    const keypair = deriveKeypair(generateSeed({ entropy: Buffer.from(hex, 'hex'), algorithm: 'ed25519' }));
    wallet = new Wallet(keypair.publicKey, keypair.privateKey);
  }
  // Scheme 3 verifies only ed25519, so a secp256k1 account could deposit and then never withdraw.
  if (!wallet.publicKey.toUpperCase().startsWith('ED')) {
    throw new Error('XRPL privateKey is a secp256k1 seed; withdrawals need an ed25519 (sEd…) account');
  }
  return wallet;
}

/**
 * XRPL wallet provider. Two modes:
 *   - GemWallet: wraps the injected API — the wallet holds the key and autofills transactions.
 *   - private key: signs locally via `xrpl`, for headless flows/tests.
 *
 * Implements {@link IXrpWalletProvider}: the sdk's `XrpSpokeService` builds the memo Payment and
 * the withdraw-auth message; the wallet only signs.
 *
 * Scheme 3 (withdraw auth) differs from Tron's scheme 1 in two ways that are easy to get wrong,
 * and both are handled here:
 *   - `signMessage` returns a RAW ed25519 signature over the 32-byte hash — no prefix, no envelope;
 *   - `getPublicKey` returns the 33-byte `0xED`-prefixed key, which must be submitted with the
 *     withdrawal because an ed25519 signature cannot recover its signer.
 */
export class XrpWalletProvider extends BaseWalletProvider<XrpWalletDefaults> implements IXrpWalletProvider {
  public readonly chainType = 'XRP' as const;
  private readonly rpcUrl: string;
  private readonly wallet?: Wallet;
  private readonly gemWallet?: GemWalletLike;
  private readonly browserAddress?: string;

  constructor(config: XrpWalletConfig) {
    super(config.defaults);
    this.rpcUrl = config.endpoint ?? this.defaults.rpcUrl ?? DEFAULT_RPC;

    if (isPrivateKeyXrpWalletConfig(config)) {
      this.wallet = walletFromSecret(config.privateKey);
      return;
    }
    if (isGemWalletXrpWalletConfig(config)) {
      this.gemWallet = config.gemWallet;
      this.browserAddress = config.address;
      return;
    }
    throw new Error('Invalid XRPL wallet configuration');
  }

  public async getWalletAddress(): Promise<string> {
    if (this.wallet) return this.wallet.classicAddress;
    if (this.browserAddress) return this.browserAddress;
    const res = await this.gemWallet?.getAddress();
    const address = res?.result?.address;
    if (!address) throw new Error('XRPL wallet not connected (no address)');
    return address;
  }

  /**
   * The 33-byte `0xED`-prefixed ed25519 public key, 0x-hex.
   *
   * Required by scheme 3: the contract derives `ripemd160(sha256(publicKey))` and compares it to
   * the withdrawal's `sender`, so a key from a different account fails as an identity mismatch
   * rather than a bad signature.
   */
  public async getPublicKey(): Promise<`0x${string}`> {
    const raw = this.wallet ? this.wallet.publicKey : (await this.gemWallet?.getPublicKey())?.result?.publicKey;
    if (!raw) throw new Error('XRPL wallet returned no public key');
    const hex = raw.replace(/^0x/, '').toUpperCase();
    if (!hex.startsWith('ED')) {
      // Fail loudly rather than submit a withdrawal the contract will reject: a secp256k1 account
      // has no supported scheme, so this account can deposit but can never withdraw.
      throw new Error(`XRPL account is not ed25519 (public key ${hex.slice(0, 4)}…) — scheme 3 requires ed25519`);
    }
    return `0x${hex.toLowerCase()}`;
  }

  /** Sign the 32-byte withdraw-auth hash as a raw ed25519 signature — the bytes signed are the hash. */
  public async signMessage(hash: `0x${string}`): Promise<`0x${string}`> {
    const hex = hash.replace(/^0x/, '').toUpperCase();
    if (this.wallet) {
      // `sign` over raw bytes; xrpl exposes the keypair's ed25519 signing directly.
      return `0x${sign(hex, this.wallet.privateKey).toLowerCase()}`;
    }
    // `isHex`: sign the 32 decoded bytes, not the 64-character string.
    const res = await this.gemWallet?.signMessage(hex, true);
    const sig = res?.result?.signedMessage;
    if (!sig) throw new Error('XRPL wallet returned no signature');
    return `0x${sig.replace(/^0x/, '').toLowerCase()}`;
  }

  /**
   * Sign an unsigned Payment.
   *
   * Sequence/Fee/LastLedgerSequence are deliberately absent from the transaction the sdk builds —
   * GemWallet autofills them and rejects a transaction that pins them, and the raw-key path
   * autofills from the node here rather than racing the wallet for the account's Sequence.
   */
  public async signTransaction(tx: XrpUnsignedTransaction): Promise<XrpSignedTransaction> {
    if (this.wallet) {
      const autofilled = await this.autofill(tx);
      const signed = this.wallet.sign(autofilled);
      return { tx_blob: signed.tx_blob, hash: signed.hash };
    }
    await this.assertGemWalletOnMainnet();
    // GemWallet submits as well as signs, so there is no blob to hand back — the hash it returns
    // is the settled identifier the caller needs.
    const recovery = {
      kind: 'xrp-payment',
      account: tx.Account,
      destination: tx.Destination,
      memo: tx.Memos?.[0]?.Memo.MemoData,
      amount: typeof tx.Amount === 'string' ? tx.Amount : { ...tx.Amount },
      attemptedAtMs: Date.now(),
    } satisfies XrpPaymentRecovery;
    const indeterminate = (cause: unknown) =>
      new IndeterminateOutcomeError('GemWallet returned no transaction hash', { cause, recovery });
    let res: Awaited<ReturnType<GemWalletLike['submitTransaction']>>;
    try {
      res = await this.gemWallet?.submitTransaction({ transaction: tx });
    } catch (error) {
      throw indeterminate(error);
    }
    if (res?.type === 'reject') throw new Error('GemWallet transaction was rejected by the user');
    const hash = res?.result?.hash;
    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/i.test(hash)) throw indeterminate(res);
    return { tx_blob: '', hash };
  }

  /**
   * Sign a TrustSet. The raw-key path autofills and signs locally; GemWallet submits it through the
   * adapter's `submitTrustSet`, so it returns the hash with an empty blob. GemWallet must be on the XRPL
   * Mainnet and on `tx.Account` right now, and a submit that may have happened throws an
   * IndeterminateOutcomeError.
   */
  public async signTrustSet(tx: XrpUnsignedTrustSet): Promise<XrpSignedTransaction> {
    if (this.wallet) {
      const signed = this.wallet.sign(await this.autofill(tx));
      return { tx_blob: signed.tx_blob, hash: signed.hash };
    }
    const gemWallet = this.gemWallet;
    if (!gemWallet?.submitTrustSet) {
      throw new Error('This GemWallet adapter cannot submit a TrustSet (no submitTrustSet)');
    }
    await this.assertGemWalletOnMainnet();
    // The connection address is cached, so ask GemWallet which account would sign now.
    const live = (await gemWallet.getAddress())?.result?.address;
    if (live !== tx.Account) {
      throw new Error(
        `GemWallet is on ${live ?? 'no account'}, not ${tx.Account} — switch it before adding the trustline`,
      );
    }
    const indeterminate = (cause: unknown) =>
      new IndeterminateOutcomeError('GemWallet returned no TrustSet hash; check the account before retrying', {
        cause,
      });
    let res: Awaited<ReturnType<NonNullable<GemWalletLike['submitTrustSet']>>>;
    try {
      res = await gemWallet.submitTrustSet({ transaction: tx });
    } catch (error) {
      throw indeterminate(error);
    }
    if (res?.type === 'reject') throw new Error('GemWallet transaction was rejected by the user');
    const hash = res?.result?.hash;
    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/i.test(hash)) throw indeterminate(res);
    return { tx_blob: '', hash };
  }

  /** GemWallet submits to whichever ledger it is set to; on another, a transaction lands where SODAX never looks. */
  private async assertGemWalletOnMainnet(): Promise<void> {
    const network = (await this.gemWallet?.getNetwork?.())?.result;
    if (!network?.chain || !network.network) {
      throw new Error('GemWallet did not confirm the XRPL Mainnet');
    }
    if (network.chain !== 'XRPL' || network.network !== 'Mainnet') {
      throw new Error(`GemWallet is set to ${network.chain} ${network.network} — switch it to the XRPL Mainnet`);
    }
  }

  /** Fill Sequence/Fee/LastLedgerSequence from the node for the raw-key path. */
  private async autofill<T extends XrpUnsignedTransaction | XrpUnsignedTrustSet>(tx: T): Promise<T> {
    const [info, ledger, fee] = await Promise.all([
      this.rpc<{ account_data?: { Sequence?: number } }>('account_info', {
        account: tx.Account,
        ledger_index: 'current',
      }),
      this.rpc<{ ledger_current_index?: number }>('ledger_current', {}),
      this.rpc<{ drops?: { open_ledger_fee?: string } }>('fee', {}),
    ]);
    return {
      ...tx,
      Sequence: tx.Sequence ?? info.account_data?.Sequence,
      Fee: tx.Fee ?? fee.drops?.open_ledger_fee ?? '12',
      // A ledger window bounds how long a signed transaction stays submittable, so a stalled
      // submit expires instead of landing unexpectedly later.
      LastLedgerSequence: tx.LastLedgerSequence ?? (ledger.ledger_current_index ?? 0) + 20,
      SigningPubKey: this.wallet?.publicKey,
    };
  }

  public async waitForTransactionReceipt(txHash: string): Promise<XrpRawTransactionReceipt> {
    const value = txHash.replace(/^0x/, '').toUpperCase();
    const deadline = Date.now() + XRP_RECEIPT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      try {
        const tx = await this.rpc<XrpRawTransactionReceipt>(
          'tx',
          { transaction: value, binary: false },
          Math.min(XRP_RPC_TIMEOUT_MS, deadline - Date.now()),
        );
        // Only a VALIDATED ledger is final on XRPL; an unvalidated result can still change.
        if (tx.validated) return tx;
      } catch {
        // `txnNotFound` until the transaction is in a ledger — expected, keep polling.
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await new Promise(r => setTimeout(r, Math.min(XRP_POLL_INTERVAL_MS, remaining)));
    }
    throw new Error(`xrpl tx ${txHash} not validated in time`);
  }

  private async rpc<T>(method: string, params: Record<string, unknown>, timeoutMs = XRP_RPC_TIMEOUT_MS): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(this.rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, params: [params] }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`xrpl rpc ${method}: ${res.status}`);
      const body = (await res.json()) as { result?: T & { error?: string } };
      if (!body.result) throw new Error(`xrpl rpc ${method}: no result`);
      if (body.result.error) throw new Error(`xrpl rpc ${method}: ${body.result.error}`);
      return body.result;
    } finally {
      clearTimeout(timer);
    }
  }
}
