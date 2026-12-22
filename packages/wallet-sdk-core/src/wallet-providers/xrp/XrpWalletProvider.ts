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
 * Accepts a family seed (`sEd…`) or exactly 16 bytes of entropy: derivation ignores further bytes, so a longer value
 * would sign for an unexpected account. Errors never contain the secret.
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
 * XRPL provider: GemWallet, or a private key signing locally. For withdrawals (scheme 3) it signs the raw 32-byte hash,
 * with no prefix, and {@link getPublicKey} must accompany the signature.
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
   * The 33-byte `0xED`-prefixed key, 0x-hex. An ed25519 signature cannot recover its signer, so the contract derives
   * the withdrawal's `sender` from this key.
   */
  public async getPublicKey(): Promise<`0x${string}`> {
    const raw = this.wallet ? this.wallet.publicKey : (await this.gemWallet?.getPublicKey())?.result?.publicKey;
    if (!raw) throw new Error('XRPL wallet returned no public key');
    const hex = raw.replace(/^0x/, '').toUpperCase();
    if (!hex.startsWith('ED')) {
      // Scheme 3 verifies only ed25519, so a secp256k1 account could deposit but never withdraw.
      throw new Error(`XRPL account is not ed25519 (public key ${hex.slice(0, 4)}…) — scheme 3 requires ed25519`);
    }
    return `0x${hex.toLowerCase()}`;
  }

  /** Signs the 32 bytes of the withdraw-auth hash itself, as raw ed25519. */
  public async signMessage(hash: `0x${string}`): Promise<`0x${string}`> {
    const hex = hash.replace(/^0x/, '').toUpperCase();
    if (this.wallet) {
      return `0x${sign(hex, this.wallet.privateKey).toLowerCase()}`;
    }
    // `isHex`: sign the 32 decoded bytes, not the 64-character string.
    const res = await this.gemWallet?.signMessage(hex, true);
    const sig = res?.result?.signedMessage;
    if (!sig) throw new Error('XRPL wallet returned no signature');
    return `0x${sig.replace(/^0x/, '').toLowerCase()}`;
  }

  /**
   * Signs a Payment. The sdk leaves out Sequence, Fee and LastLedgerSequence: GemWallet rejects a transaction that pins
   * them, and the raw-key path fills them from the node here.
   */
  public async signTransaction(tx: XrpUnsignedTransaction): Promise<XrpSignedTransaction> {
    if (this.wallet) {
      const autofilled = await this.autofill(tx);
      const signed = this.wallet.sign(autofilled);
      return { tx_blob: signed.tx_blob, hash: signed.hash };
    }
    await this.assertGemWalletOnMainnet();
    // GemWallet submits as well as signs, so there is no blob to return, only the hash.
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
   * Signs a TrustSet; GemWallet also submits it, returning the hash with an empty blob. Throws
   * IndeterminateOutcomeError when a submission may have gone through.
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
      // Bounds how long a signed transaction stays valid, so a stalled submit expires instead of landing later.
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
        // `txnNotFound` is expected until the transaction is in a ledger.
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
