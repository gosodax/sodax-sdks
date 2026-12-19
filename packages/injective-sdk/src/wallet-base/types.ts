import type { TxRaw } from '../proto/core/cosmos/tx/v1beta1/tx_pb.js';
import type { DirectSignResponse } from '../sdk-ts/core/tx/tx.js';
import type { ChainId, EvmChainId } from '../ts-types/index.js';
import type { Wallet, WalletDeviceType } from './enums.js';

interface BrowserEip1193RequestArguments {
  method: string;
  params?: unknown[] | object;
}

/** An injected EIP-1193 provider (`window.ethereum` and wallet-specific globals), with the wallet flags it may set. */
export interface BrowserEip1193Provider {
  request(args: BrowserEip1193RequestArguments): Promise<unknown>;
  on(event: string, listener: (...args: never[]) => void): void;
  removeListener(event: string, listener: (...args: never[]) => void): void;
  providers?: BrowserEip1193Provider[];
  isTrust?: boolean;
  isKeplr?: boolean;
  isRabby?: boolean;
  isRainbow?: boolean;
  isPhantom?: boolean;
  isBitGet?: boolean;
  isBitKeep?: boolean;
  isMetaMask?: boolean;
  isOkxWallet?: boolean;
  isTrustWallet?: boolean;
}

export interface EIP6963ProviderDetail {
  info: { rdns: string; uuid: string; name: string; icon: string };
  provider: BrowserEip1193Provider;
}

/** The Cosmos-wallet hooks the fee-delegation broadcaster toggles around signing. */
export interface CosmosWalletAbstraction {
  enableGasCheck?(chainId: ChainId): Promise<void> | void;
  disableGasCheck?(chainId: ChainId): Promise<void> | void;
}

export interface WalletStrategyEvmOptions {
  evmChainId: EvmChainId | number;
  rpcUrl?: string;
  rpcUrls?: Partial<Record<number, string>>;
}

export interface CosmosTransactionToSign {
  txRaw: TxRaw;
  accountNumber: number;
  chainId: string;
  /** Injective (bech32) address of the signer. */
  address: string;
}

/** What `BaseWalletStrategy` needs from a concrete wallet strategy. */
export interface ConcreteWalletStrategy {
  getAddresses(): Promise<string[]>;
  getWalletDeviceType(): Promise<WalletDeviceType>;
  /** Public key in base64 (Cosmos wallets only). */
  getPubKey(address?: string): Promise<string>;
  enable(): Promise<boolean>;
  getEthereumChainId(): Promise<string>;
  signEip712TypedData(eip712TypedData: string, address: string, options?: { txTimeout?: number }): Promise<string>;
  signCosmosTransaction(transaction: CosmosTransactionToSign): Promise<DirectSignResponse>;
  signArbitrary(signer: string, data: string | Uint8Array): Promise<string>;
  onAccountChange?(callback: (account: string | string[]) => void): Promise<void> | void;
  initStrategy?(): Promise<void> | void;
  disconnect?(): Promise<void> | void;
  getCosmosWallet?(chainId: ChainId): CosmosWalletAbstraction;
}

export type ConcreteStrategiesArg = { [key in Wallet]?: ConcreteWalletStrategy };

export interface WalletStrategyArguments {
  chainId: ChainId;
  evmOptions?: WalletStrategyEvmOptions;
  wallet?: Wallet;
  strategies: ConcreteStrategiesArg;
}
