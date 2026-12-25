import type { ICoreWallet } from '../wallet/wallet.js';

/** Dust limit in satoshis: nodes reject outputs below it, so native-BTC deposits and deliveries must clear it. */
export const BITCOIN_DUST_SATS = 546n;

export function isSupportedBitcoinAddressType(addressType: string): addressType is BtcAddressType {
  return (BTC_ADDRESS_TYPES as readonly string[]).includes(addressType);
}

export function detectBitcoinAddressType(address: string): BtcAddressType {
  if (address.startsWith('bc1p') || address.startsWith('tb1p')) return 'P2TR';
  if (address.startsWith('bc1') || address.startsWith('tb1')) return 'P2WPKH';
  if (address.startsWith('3') || address.startsWith('2')) return 'P2SH';
  if (address.startsWith('1') || address.startsWith('m') || address.startsWith('n')) return 'P2PKH';
  throw new Error(`Unknown Bitcoin address type: ${address}`);
}

/**
 * Signers and verifiers must branch on this: Taproot keys are x-only so ECDSA cannot sign for them, while
 * UniSat/OKX reject BIP-322 on P2SH/P2PKH, which therefore use ECDSA (BIP-137).
 */
export function usesBip322MessageSigning(addressType: BtcAddressType): boolean {
  return addressType === 'P2WPKH' || addressType === 'P2TR';
}

export const BTC_WALLET_ADDRESS_TYPES = ['taproot', 'segwit'] as const;
export type BtcWalletAddressType = (typeof BTC_WALLET_ADDRESS_TYPES)[number];

const BTC_ADDRESS_TYPES = ['P2PKH', 'P2SH', 'P2WPKH', 'P2TR'] as const;

export type BtcAddressType = (typeof BTC_ADDRESS_TYPES)[number];

/** `to` is the reserve, `value` sats, `data` the OP_RETURN memo (payload hash, 64 bare lowercase hex characters). */
export type BitcoinRawTransaction = {
  from: string;
  to: string;
  value: bigint;
  data: string;
  token: string;
  /** The unsigned payment, ready to sign: a Base64 PSBT over the sender's confirmed UTXOs at the current fee rate. */
  psbt: string;
};

export type BitcoinReturnType<Raw extends boolean> = Raw extends true
  ? BitcoinRawTransaction
  : Raw extends false
    ? string
    : BitcoinRawTransaction | string;

/** Subset of an Esplora `/tx/:txid/status` the sdk reads. */
export type BitcoinRawTransactionReceipt = {
  txid: string;
  confirmed: boolean;
  block_height?: number;
};

/** In sats, for a typical one-input deposit at the current fee rate. */
export type BitcoinGasEstimate = {
  fee: bigint;
  feeRate: number;
};

export interface IBitcoinWalletProvider extends ICoreWallet {
  readonly chainType: 'BITCOIN';
  getWalletAddress(): Promise<string>;

  /** `psbt` is Base64. Resolves to a raw transaction in hex or, from some wallets, a signed PSBT in hex or Base64. */
  signTransaction(psbt: string, finalize?: boolean): Promise<string>;

  signEcdsaMessage(message: string): Promise<string>;

  /** Base64. BIP-322, or BIP-137 for a legacy `1…` address when the wallet cannot sign BIP-322 for one. */
  signBip322Message(message: string): Promise<string>;

  /** Hex. A Taproot deposit needs it; callers guard before use. */
  getPublicKey?(): Promise<string>;

  /** Resolves to the transaction hash. */
  sendBitcoin(toAddress: string, satoshis: bigint): Promise<string>;
}
