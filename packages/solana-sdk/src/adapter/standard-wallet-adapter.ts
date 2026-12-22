import type { WalletAccount } from '@wallet-standard/base';
import {
  StandardConnect,
  type StandardConnectInput,
  StandardDisconnect,
  StandardEvents,
  type StandardEventsChangeProperties,
} from '@wallet-standard/features';
import { EventEmitter } from 'eventemitter3';
import { encodeBase58 } from '../core/bytes.js';
import { PublicKey } from '../core/public-key.js';
import type { Signer } from '../core/transaction.js';
import type { BlockhashWithExpiryBlockHeight, Commitment, SendOptions } from '../rpc/types.js';
import {
  chainOf,
  SignAndSendTransaction,
  SignIn,
  SignMessage,
  SignTransaction,
  type SolanaSignInInput,
  type SolanaSignInOutput,
  type SolanaStandardWallet,
  type TransactionVersion,
  walletCommitment,
} from './features.js';
import { type AnyTransaction, decodeLike, isVersioned, serializeUnsigned } from './transaction.js';
import { WalletError } from './wallet-error.js';

type WalletAdapterEvents = {
  connect(publicKey: PublicKey): void;
  disconnect(): void;
  error(error: WalletError): void;
  readyStateChange(readyState: WalletReadyState): void;
};

/** Wallets register from the page, so there are none to use while rendering on a server. */
export type WalletReadyState = 'Installed' | 'Unsupported';

export type SendTransactionOptions = SendOptions & { signers?: Signer[] };

export type SendingConnection = {
  readonly rpcEndpoint: string;
  readonly commitment?: Commitment;
  getLatestBlockhash(config: {
    commitment?: Commitment;
    minContextSlot?: number;
  }): Promise<BlockhashWithExpiryBlockHeight>;
  sendRawTransaction(transaction: Uint8Array, options?: SendOptions): Promise<string>;
};

export type SignTransactionMethod = <T extends AnyTransaction>(transaction: T) => Promise<T>;
export type SignAllTransactionsMethod = <T extends AnyTransaction>(transactions: T[]) => Promise<T[]>;
export type SignMessageMethod = (message: Uint8Array) => Promise<Uint8Array>;
export type SignInMethod = (input?: SolanaSignInInput) => Promise<SolanaSignInOutput>;

/** Drives a Wallet Standard wallet through the Solana wallet-adapter interface. */
export class StandardWalletAdapter extends EventEmitter<WalletAdapterEvents> {
  readonly standard = true;
  readonly url = 'https://github.com/solana-labs/wallet-standard';
  readonly readyState: WalletReadyState =
    typeof window === 'undefined' || typeof document === 'undefined' ? 'Unsupported' : 'Installed';
  readonly wallet: SolanaStandardWallet;

  // Present only while the wallet and its connected account support them.
  signTransaction?: SignTransactionMethod;
  signAllTransactions?: SignAllTransactionsMethod;
  signMessage?: SignMessageMethod;
  signIn?: SignInMethod;

  #account: WalletAccount | null = null;
  #publicKey: PublicKey | null = null;
  #connecting = false;
  #disconnecting = false;
  readonly #stopListening: () => void;

  constructor(wallet: SolanaStandardWallet) {
    super();
    this.wallet = wallet;
    this.#stopListening = wallet.features[StandardEvents].on('change', change => this.#onChange(change));
    this.#updateMethods();
  }

  get name(): string {
    return this.wallet.name;
  }

  get icon(): string {
    return this.wallet.icon;
  }

  get publicKey(): PublicKey | null {
    return this.#publicKey;
  }

  get connected(): boolean {
    return this.#publicKey !== null;
  }

  get connecting(): boolean {
    return this.#connecting;
  }

  /** `null` when the wallet only takes legacy transactions. */
  get supportedTransactionVersions(): ReadonlySet<TransactionVersion> | null {
    const feature = this.wallet.features[SignAndSendTransaction] ?? this.wallet.features[SignTransaction];
    const versions = feature?.supportedTransactionVersions ?? [];
    return versions.length === 1 && versions[0] === 'legacy' ? null : new Set(versions);
  }

  destroy(): void {
    this.#account = null;
    this.#publicKey = null;
    this.#connecting = false;
    this.#disconnecting = false;
    this.#stopListening();
  }

  /** Reconnects without prompting; the wallet declines unless the user approved this site before. */
  autoConnect(): Promise<void> {
    return this.#connect({ silent: true });
  }

  connect(): Promise<void> {
    return this.#connect();
  }

  async disconnect(): Promise<void> {
    const feature = this.wallet.features[StandardDisconnect];
    if (feature) {
      try {
        this.#disconnecting = true;
        await feature.disconnect();
      } catch (error) {
        this.emit('error', new WalletError('WalletDisconnectionError', error));
      } finally {
        this.#disconnecting = false;
      }
    }
    this.#setAccount(null);
  }

  sendTransaction(
    transaction: AnyTransaction,
    connection: SendingConnection,
    { signers = [], ...options }: SendTransactionOptions = {},
  ): Promise<string> {
    return this.#reportErrors(async () => {
      const account = this.#requireAccount();
      const send = this.#senderFor(account);
      const chain = chainOf(connection.rpcEndpoint);
      if (!account.chains.includes(chain)) throw new WalletError('WalletSendTransactionError');

      try {
        await prepare(transaction, account, connection, options);
        if (signers.length > 0) {
          if (isVersioned(transaction)) transaction.sign(signers);
          else transaction.partialSign(...signers);
        }
        const preflightCommitment = walletCommitment(options.preflightCommitment ?? connection.commitment);
        const input = { account, chain, transaction: serializeUnsigned(transaction) };
        return await send(input, { ...options, preflightCommitment }, connection);
      } catch (error) {
        throw WalletError.from('WalletSendTransactionError', error);
      }
    });
  }

  /** Prefers the wallet's own sending, and otherwise signs with it and sends through the connection. */
  #senderFor(account: WalletAccount) {
    const { [SignAndSendTransaction]: sending, [SignTransaction]: signing } = this.wallet.features;
    type Input = Parameters<NonNullable<typeof sending>['signAndSendTransaction']>[0];
    type Options = NonNullable<Input['options']>;

    if (sending && account.features.includes(SignAndSendTransaction)) {
      return async (input: Input, { preflightCommitment, skipPreflight, maxRetries, minContextSlot }: Options) => {
        const options = { preflightCommitment, skipPreflight, maxRetries, minContextSlot };
        const [output] = await sending.signAndSendTransaction({ ...input, options });
        return encodeBase58(requireOutput(output).signature);
      };
    }
    if (signing && account.features.includes(SignTransaction)) {
      return async (input: Input, options: Options, connection: SendingConnection) => {
        const { preflightCommitment, minContextSlot } = options;
        const [output] = await signing.signTransaction({ ...input, options: { preflightCommitment, minContextSlot } });
        return connection.sendRawTransaction(requireOutput(output).signedTransaction, options);
      };
    }
    throw new WalletError('WalletAccountError');
  }

  #signAll<T extends AnyTransaction>(transactions: T[]): Promise<T[]> {
    return this.#reportErrors(async () => {
      const account = this.#requireAccount(SignTransaction);
      const feature = this.#requireFeature(SignTransaction);
      try {
        const inputs = transactions.map(transaction => ({ account, transaction: serializeUnsigned(transaction) }));
        const outputs = await feature.signTransaction(...inputs);
        return transactions.map((transaction, index) =>
          decodeLike(transaction, requireOutput(outputs[index]).signedTransaction),
        );
      } catch (error) {
        throw WalletError.from('WalletSignTransactionError', error);
      }
    });
  }

  async #signOne<T extends AnyTransaction>(transaction: T): Promise<T> {
    const [signed] = await this.#signAll([transaction]);
    return requireOutput(signed);
  }

  #signMessage(message: Uint8Array): Promise<Uint8Array> {
    return this.#reportErrors(async () => {
      const account = this.#requireAccount(SignMessage);
      const feature = this.#requireFeature(SignMessage);
      try {
        const [output] = await feature.signMessage({ account, message });
        return requireOutput(output).signature;
      } catch (error) {
        throw WalletError.from('WalletSignMessageError', error);
      }
    });
  }

  #signIn(input: SolanaSignInInput = {}): Promise<SolanaSignInOutput> {
    return this.#reportErrors(async () => {
      const feature = this.#requireFeature(SignIn);
      try {
        const output = requireOutput((await feature.signIn(input))[0]);
        this.#setAccount(output.account);
        return output;
      } catch (error) {
        throw WalletError.from('WalletSignInError', error);
      }
    });
  }

  async #connect(input?: StandardConnectInput): Promise<void> {
    if (this.connected || this.connecting) return;
    this.#connecting = true;
    try {
      await this.#reportErrors(async () => {
        if (this.readyState !== 'Installed') throw new WalletError('WalletNotReadyError');
        if (this.wallet.accounts.length === 0) {
          await this.wallet.features[StandardConnect].connect(input).catch((error: unknown) => {
            throw new WalletError('WalletConnectionError', error);
          });
        }
        const [account] = this.wallet.accounts;
        if (!account) throw new WalletError('WalletAccountError');
        this.#setAccount(account);
      });
    } finally {
      this.#connecting = false;
    }
  }

  #setAccount(account: WalletAccount | null): void {
    const publicKey = account && parseAddress(account.address);
    this.#account = account;
    this.#publicKey = publicKey;
    this.#updateMethods();
    if (publicKey) this.emit('connect', publicKey);
    else this.emit('disconnect');
  }

  #onChange({ accounts, features }: StandardEventsChangeProperties): void {
    if (accounts && this.#account && !this.#disconnecting) {
      const [account] = this.wallet.accounts;
      if (!account) this.emit('error', new WalletError('WalletDisconnectedError'));
      if (account !== this.#account) this.#setAccount(account ?? null);
    }
    if (features) this.#updateMethods();
  }

  #updateMethods(): void {
    const canUse = (feature: typeof SignTransaction | typeof SignMessage): boolean =>
      feature in this.wallet.features && this.#account?.features.includes(feature) === true;

    if (canUse(SignTransaction)) {
      this.signTransaction = transaction => this.#signOne(transaction);
      this.signAllTransactions = transactions => this.#signAll(transactions);
    } else {
      delete this.signTransaction;
      delete this.signAllTransactions;
    }
    if (canUse(SignMessage)) this.signMessage = message => this.#signMessage(message);
    else delete this.signMessage;
    if (SignIn in this.wallet.features) this.signIn = input => this.#signIn(input);
    else delete this.signIn;
  }

  #requireAccount(feature?: typeof SignTransaction | typeof SignMessage): WalletAccount {
    if (!this.#account) throw new WalletError('WalletNotConnectedError');
    if (feature && !this.#account.features.includes(feature)) throw new WalletError('WalletAccountError');
    return this.#account;
  }

  #requireFeature<Name extends typeof SignTransaction | typeof SignMessage | typeof SignIn>(name: Name) {
    const feature = this.wallet.features[name];
    if (!feature) throw new WalletError('WalletConfigError');
    return feature;
  }

  /** Emits what `run` throws as an `error` event, then rethrows it. */
  async #reportErrors<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof WalletError) this.emit('error', error);
      throw error;
    }
  }
}

function parseAddress(address: string): PublicKey {
  try {
    return new PublicKey(address);
  } catch (error) {
    throw new WalletError('WalletPublicKeyError', error);
  }
}

function requireOutput<T>(output: T | undefined): T {
  if (output === undefined) throw new Error('The wallet returned no result');
  return output;
}

/** Fills in the fee payer and blockhash of a legacy transaction; a versioned one already carries both. */
async function prepare(
  transaction: AnyTransaction,
  account: WalletAccount,
  connection: SendingConnection,
  { preflightCommitment, minContextSlot }: SendOptions,
): Promise<void> {
  if (isVersioned(transaction)) return;
  transaction.feePayer ??= new PublicKey(account.address);
  transaction.recentBlockhash ??= (
    await connection.getLatestBlockhash({ commitment: preflightCommitment, minContextSlot })
  ).blockhash;
}
