import { Wallet } from './enums.js';

/** The wrapper the Web3Gateway uses to build the EIP-712 typed data of a fee-delegated transaction. */
export type EIP712WrapperVersion = 'v2' | 'v3';

const evmWallets: readonly Wallet[] = [
  Wallet.Magic,
  Wallet.Rabby,
  Wallet.Privy,
  Wallet.BitGet,
  Wallet.Ledger,
  Wallet.Phantom,
  Wallet.Rainbow,
  Wallet.Turnkey,
  Wallet.Metamask,
  Wallet.KeplrEvm,
  Wallet.OkxWallet,
  Wallet.PrivateKey,
  Wallet.TrezorBip32,
  Wallet.TrezorBip44,
  Wallet.TrustWallet,
  Wallet.LedgerLegacy,
  Wallet.WalletConnect,
  Wallet.CosmostationEth,
];

const evmBrowserWallets: readonly Wallet[] = [
  Wallet.Rabby,
  Wallet.BitGet,
  Wallet.Phantom,
  Wallet.Rainbow,
  Wallet.Metamask,
  Wallet.KeplrEvm,
  Wallet.OkxWallet,
  Wallet.TrustWallet,
];

const cosmosBrowserWallets: readonly Wallet[] = [
  Wallet.Leap,
  Wallet.Keplr,
  Wallet.Ninji,
  Wallet.OWallet,
  Wallet.Cosmostation,
];

export const isEvmWallet = (wallet: Wallet): boolean => evmWallets.includes(wallet);

export const isCosmosWallet = (wallet: Wallet): boolean => !isEvmWallet(wallet);

/** EVM browser-extension wallets (signing EIP-712 through an injected EIP-1193 provider). */
export const isEvmBrowserWallet = (wallet: Wallet): boolean => evmBrowserWallets.includes(wallet);

/** Cosmos browser-extension wallets (signing Cosmos DIRECT sign docs). */
export const isCosmosBrowserWallet = (wallet: Wallet): boolean => cosmosBrowserWallets.includes(wallet);

/** The wrapper to prepare a fee-delegated transaction with: an explicit choice wins over the wallet's capability. */
export const resolveEip712Version = (wallet: Wallet, override?: EIP712WrapperVersion): EIP712WrapperVersion =>
  override ?? (wallet === Wallet.Phantom ? 'v3' : 'v2');
