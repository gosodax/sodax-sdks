import type { IdentifierString, Wallet, WalletAccount, WalletWithFeatures } from '@wallet-standard/base';
import {
  StandardConnect,
  type StandardConnectFeature,
  type StandardDisconnectFeature,
  StandardEvents,
  type StandardEventsFeature,
} from '@wallet-standard/features';
import type { Commitment, SendOptions } from '../rpc/types.js';

export const SignTransaction = 'solana:signTransaction';
export const SignAndSendTransaction = 'solana:signAndSendTransaction';
export const SignMessage = 'solana:signMessage';
export const SignIn = 'solana:signIn';

export type TransactionVersion = 'legacy' | 0 | 1;
type WalletCommitment = 'processed' | 'confirmed' | 'finalized';

type SignTransactionInput = {
  account: WalletAccount;
  transaction: Uint8Array;
  chain?: IdentifierString;
  options?: { preflightCommitment?: WalletCommitment; minContextSlot?: number };
};

type SignAndSendTransactionInput = SignTransactionInput & {
  chain: IdentifierString;
  options?: Omit<SendOptions, 'preflightCommitment'> & { preflightCommitment?: WalletCommitment };
};

/** The Sign-In With Solana fields a wallet shows; every one is optional. */
export type SolanaSignInInput = {
  readonly domain?: string;
  readonly address?: string;
  readonly statement?: string;
  readonly uri?: string;
  readonly version?: string;
  readonly chainId?: string;
  readonly nonce?: string;
  readonly issuedAt?: string;
  readonly expirationTime?: string;
  readonly notBefore?: string;
  readonly requestId?: string;
  readonly resources?: readonly string[];
};

export type SolanaSignInOutput = {
  readonly account: WalletAccount;
  readonly signedMessage: Uint8Array;
  readonly signature: Uint8Array;
  readonly signatureType?: 'ed25519';
};

type SolanaFeatures = {
  readonly [SignTransaction]: {
    readonly supportedTransactionVersions: readonly TransactionVersion[];
    signTransaction(...inputs: SignTransactionInput[]): Promise<readonly { signedTransaction: Uint8Array }[]>;
  };
  readonly [SignAndSendTransaction]: {
    readonly supportedTransactionVersions: readonly TransactionVersion[];
    signAndSendTransaction(...inputs: SignAndSendTransactionInput[]): Promise<readonly { signature: Uint8Array }[]>;
  };
  readonly [SignMessage]: {
    signMessage(
      ...inputs: { account: WalletAccount; message: Uint8Array }[]
    ): Promise<readonly { signedMessage: Uint8Array; signature: Uint8Array }[]>;
  };
  readonly [SignIn]: {
    signIn(...inputs: SolanaSignInInput[]): Promise<readonly SolanaSignInOutput[]>;
  };
};

/** A Wallet Standard wallet that can sign Solana transactions. */
export type SolanaStandardWallet = WalletWithFeatures<
  StandardConnectFeature & StandardEventsFeature & Partial<StandardDisconnectFeature & SolanaFeatures>
>;

export const isSolanaWallet = (wallet: Wallet): wallet is SolanaStandardWallet =>
  StandardConnect in wallet.features &&
  StandardEvents in wallet.features &&
  (SignAndSendTransaction in wallet.features || SignTransaction in wallet.features);

/** Reads the cluster from the endpoint's name, and assumes mainnet when it says nothing. */
export function chainOf(endpoint: string): `solana:${string}` {
  if (endpoint.includes('https://api.mainnet-beta.solana.com')) return 'solana:mainnet';
  if (/\bdevnet\b/i.test(endpoint)) return 'solana:devnet';
  if (/\btestnet\b/i.test(endpoint)) return 'solana:testnet';
  if (/\blocalhost\b/i.test(endpoint) || /\b127\.0\.0\.1\b/.test(endpoint)) return 'solana:localnet';
  return 'solana:mainnet';
}

/** The Wallet Standard name of a commitment; web3.js still accepts the retired ones. */
export function walletCommitment(commitment: Commitment | undefined): WalletCommitment | undefined {
  switch (commitment) {
    case 'recent':
      return 'processed';
    case 'single':
    case 'singleGossip':
      return 'confirmed';
    case 'max':
    case 'root':
      return 'finalized';
    default:
      return commitment;
  }
}
