import { Buffer } from 'buffer';
import {
  type Commitment,
  type ConnectionConfig,
  createConnection,
  createTransaction,
  deserializeTransaction,
  getAssociatedTokenAddress,
  PublicKey,
  type RpcResponseAndContext,
  type SendOptions,
  type SolanaConnection,
  type SolanaVersionedTransaction,
  type TokenAmount,
  TransactionInstruction,
} from '@sodax/solana-sdk';
import { Keypair } from '@sodax/solana-sdk/wallet';
import type {
  ISolanaWalletProvider,
  SolanaAccountMeta,
  SolanaBase58PublicKey,
  SolanaRpcResponseAndContext,
  SolanaSerializedTransaction,
  SolanaSignatureResult,
  SolanaRawTransactionInstruction,
  TransactionSignature,
  SolanaRawTransaction,
} from '@sodax/types';
import { BaseWalletProvider } from '../BaseWalletProvider.js';
import { shallowMerge } from '../../utils/index.js';
import type {
  BrowserExtensionSolanaWalletConfig,
  PrivateKeySolanaWalletConfig,
  SolanaWalletConfig,
  SolanaWalletDefaults,
  WalletContextState,
} from './types.js';

const DEFAULT_CONNECTION_COMMITMENT: Commitment = 'confirmed';
const DEFAULT_CONFIRM_COMMITMENT: Commitment = 'finalized';

function isPrivateKeySolanaWalletConfig(
  walletConfig: SolanaWalletConfig,
): walletConfig is PrivateKeySolanaWalletConfig {
  return 'privateKey' in walletConfig;
}

function isBrowserExtensionSolanaWalletConfig(
  walletConfig: SolanaWalletConfig,
): walletConfig is BrowserExtensionSolanaWalletConfig {
  // A web3.js `Keypair` also has a `publicKey`, but is not a wallet; it belongs in `privateKey`.
  return 'wallet' in walletConfig && !('secretKey' in walletConfig.wallet);
}

export class SolanaWalletProvider extends BaseWalletProvider<SolanaWalletDefaults> implements ISolanaWalletProvider {
  public readonly chainType = 'SOLANA' as const;
  public readonly connection: SolanaConnection;
  private readonly wallet: Keypair | WalletContextState;

  constructor(walletConfig: SolanaWalletConfig) {
    super(walletConfig.defaults);
    const connectionConfig: ConnectionConfig = this.defaults.connectionConfig ?? {
      commitment: this.defaults.connectionCommitment ?? DEFAULT_CONNECTION_COMMITMENT,
    };

    if (isPrivateKeySolanaWalletConfig(walletConfig)) {
      this.wallet = Keypair.fromSecretKey(walletConfig.privateKey);
      this.connection = createConnection(walletConfig.endpoint, connectionConfig);
      return;
    }

    if (isBrowserExtensionSolanaWalletConfig(walletConfig)) {
      this.wallet = walletConfig.wallet;
      this.connection = createConnection(walletConfig.endpoint, connectionConfig);
      return;
    }

    throw new Error('Invalid wallet configuration');
  }

  public async waitForConfirmation(
    signature: string,
    commitment: Commitment = this.defaults.confirmCommitment ?? DEFAULT_CONFIRM_COMMITMENT,
  ): Promise<SolanaRpcResponseAndContext<SolanaSignatureResult>> {
    const latestBlockhash = await this.connection.getLatestBlockhash();
    return this.connection.confirmTransaction(
      {
        signature,
        blockhash: latestBlockhash.blockhash,
        lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
      },
      commitment,
    );
  }

  public async sendTransaction(
    rawTransaction: Uint8Array | Array<number>,
    options?: SendOptions,
  ): Promise<TransactionSignature> {
    const sendOptions = shallowMerge(this.defaults.sendOptions, options);
    return this.connection.sendRawTransaction(rawTransaction, sendOptions);
  }

  public async signAndSendTransaction(params: SolanaRawTransaction): Promise<TransactionSignature> {
    const serializedTxBytes = Buffer.from(params.data, 'base64');
    const versionedTx = deserializeTransaction(serializedTxBytes);
    const signedTx = await this.signAndSerializeTransaction(versionedTx);
    return this.sendTransaction(signedTx);
  }

  public async sendTransactionWithConfirmation(
    rawTransaction: Uint8Array | Array<number>,
    optionsOrCommitment?: Commitment | { send?: SendOptions; commitment?: Commitment },
  ): Promise<TransactionSignature> {
    const isCommitmentArg = typeof optionsOrCommitment === 'string';
    const sendOpts = isCommitmentArg ? undefined : optionsOrCommitment?.send;
    const commitment = isCommitmentArg ? optionsOrCommitment : optionsOrCommitment?.commitment;

    const sendOptions = shallowMerge(this.defaults.sendOptions, sendOpts);
    const txHash = await this.connection.sendRawTransaction(rawTransaction, sendOptions);
    // Pass `commitment` through; `waitForConfirmation`'s default expr handles defaults+fallback.
    const { value } = await this.waitForConfirmation(txHash, commitment);
    if (value.err) throw new Error(`Transaction ${txHash} failed: ${JSON.stringify(value.err)}`);
    return txHash;
  }

  async buildV0Txn(rawInstructions: SolanaRawTransactionInstruction[]): Promise<SolanaSerializedTransaction> {
    const { publicKey } = this.wallet;
    if (!publicKey) {
      throw new Error('Wallet public key is not initialized');
    }
    if (!(this.wallet instanceof Keypair) && !this.wallet.signTransaction) {
      throw new Error('Wallet signTransaction is not initialized');
    }

    const instructions = this.buildTransactionInstruction(rawInstructions);
    const { blockhash } = await this.connection.getLatestBlockhash();
    return this.signAndSerializeTransaction(
      createTransaction({ payerKey: publicKey, recentBlockhash: blockhash, instructions }),
    );
  }

  public async signTransaction(transaction: SolanaVersionedTransaction): Promise<SolanaVersionedTransaction> {
    if (this.wallet instanceof Keypair) {
      return this.signTransactionWithKeypair(transaction);
    }
    return this.signTransactionWithAdapter(transaction);
  }

  public async signAndSerializeTransaction(
    transaction: SolanaVersionedTransaction,
  ): Promise<SolanaSerializedTransaction> {
    const tx = await this.signTransaction(transaction);
    return tx.serialize();
  }

  public async signTransactionWithAdapter(
    transaction: SolanaVersionedTransaction,
  ): Promise<SolanaVersionedTransaction> {
    if (this.wallet instanceof Keypair || !this.wallet.signTransaction) {
      throw new Error('Wallet signTransaction is not initialized');
    }
    return this.wallet.signTransaction(transaction);
  }

  public async signTransactionWithKeypair(
    transaction: SolanaVersionedTransaction,
  ): Promise<SolanaVersionedTransaction> {
    if (!(this.wallet instanceof Keypair)) {
      throw new Error('Cannot sign transaction with keypair in adapter mode');
    }
    transaction.sign([this.wallet]);
    return transaction;
  }

  public getWalletBase58PublicKey(): SolanaBase58PublicKey {
    if (!this.wallet.publicKey) {
      throw new Error('Wallet public key is not initialized');
    }
    return this.wallet.publicKey.toBase58();
  }

  public async getWalletAddress(): Promise<string> {
    return this.getWalletBase58PublicKey();
  }

  public async getAssociatedTokenAddress(mint: SolanaBase58PublicKey): Promise<SolanaBase58PublicKey> {
    if (!this.wallet.publicKey) {
      throw new Error('Wallet public key is not initialized');
    }
    return getAssociatedTokenAddress(new PublicKey(mint), this.wallet.publicKey).toBase58();
  }

  public async getBalance(publicKey: SolanaBase58PublicKey): Promise<number> {
    return this.connection.getBalance(new PublicKey(publicKey));
  }

  public async getTokenAccountBalance(publicKey: SolanaBase58PublicKey): Promise<RpcResponseAndContext<TokenAmount>> {
    return this.connection.getTokenAccountBalance(new PublicKey(publicKey));
  }

  private buildTransactionInstruction(rawInstructions: SolanaRawTransactionInstruction[]): TransactionInstruction[] {
    return rawInstructions.map(
      rawInstruction =>
        new TransactionInstruction({
          keys: rawInstruction.keys.map((key: SolanaAccountMeta) => ({
            pubkey: new PublicKey(key.pubkey),
            isSigner: key.isSigner,
            isWritable: key.isWritable,
          })),
          programId: new PublicKey(rawInstruction.programId),
          data: Buffer.from(rawInstruction.data),
        }),
    );
  }
}
