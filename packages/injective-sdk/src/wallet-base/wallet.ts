import { Wallet } from './enums.js';

/** The wrapper the Web3Gateway uses to build the EIP-712 typed data of a fee-delegated transaction. */
export type EIP712WrapperVersion = 'v2' | 'v3';

const evmWallets: readonly Wallet[] = [
  'magic',
  'rabby',
  'privy',
  'BitGet',
  'ledger',
  'phantom',
  'rainbow',
  'turnkey',
  'metamask',
  'keplr-evm',
  'okx-wallet',
  'private-key',
  'trezor-bip32',
  'trezor-bip44',
  'trust-wallet',
  'ledger-legacy',
  'wallet-connect',
  'cosmostation-eth',
];

const evmBrowserWallets: readonly Wallet[] = [
  'rabby',
  'BitGet',
  'phantom',
  'rainbow',
  'metamask',
  'keplr-evm',
  'okx-wallet',
  'trust-wallet',
];

const cosmosBrowserWallets: readonly Wallet[] = ['leap', 'keplr', 'ninji', 'owallet', 'cosmostation'];

export const isEvmWallet = (wallet: Wallet): boolean => evmWallets.includes(wallet);

export const isCosmosWallet = (wallet: Wallet): boolean => !isEvmWallet(wallet);

/** EVM browser-extension wallets (signing EIP-712 through an injected EIP-1193 provider). */
export const isEvmBrowserWallet = (wallet: Wallet): boolean => evmBrowserWallets.includes(wallet);

/** Cosmos browser-extension wallets (signing Cosmos DIRECT sign docs). */
export const isCosmosBrowserWallet = (wallet: Wallet): boolean => cosmosBrowserWallets.includes(wallet);

/** The wrapper to prepare a fee-delegated transaction with: an explicit choice wins over the wallet's capability. */
export const resolveEip712Version = (wallet: Wallet, override?: EIP712WrapperVersion): EIP712WrapperVersion =>
  override ?? (wallet === Wallet.Phantom ? 'v3' : 'v2');
