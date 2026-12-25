import { Buffer } from 'buffer';
import type { XAccount } from '@/types/index.js';
import {
  detectBitcoinAddressType,
  usesBip322MessageSigning,
  type IBitcoinWalletProvider,
  type BtcAddressType,
} from '@sodax/types';
import type { BitcoinWalletDefaults } from '@sodax/wallet-sdk-core';
import { WALLET_METADATA } from '@/constants.js';
import { BitcoinXConnector } from './BitcoinXConnector.js';

interface UnisatWallet {
  getAccounts(): Promise<string[]>;
  getPublicKey(): Promise<string>;
  signPsbt(psbtHex: string, options?: { autoFinalized?: boolean }): Promise<string>;
  signMessage(message: string, type?: 'bip322-simple' | 'ecdsa'): Promise<string>;
  requestAccounts(): Promise<string[]>;
  sendBitcoin(address: string, satoshis: number): Promise<string>;
}

declare global {
  interface Window {
    unisat?: UnisatWallet;
  }
}

class UnisatWalletProvider implements IBitcoinWalletProvider {
  readonly chainType = 'BITCOIN' as const;
  private cachedAddress: string;
  private readonly defaults: BitcoinWalletDefaults | undefined;

  constructor(address: string, defaults?: BitcoinWalletDefaults) {
    this.cachedAddress = address;
    this.defaults = defaults;
  }

  // Resolved lazily: after a page reload the provider is built before the extension injects `window.unisat`.
  private get unisat(): UnisatWallet {
    const u = window.unisat;
    if (!u) throw new Error('Unisat wallet not available');
    return u;
  }

  async getWalletAddress(): Promise<string> {
    try {
      const accounts = await this.unisat.getAccounts();
      if (accounts[0]) this.cachedAddress = accounts[0];
    } catch {
      // Wallet locked: fall through to the cached address.
    }
    return this.cachedAddress;
  }

  async getPublicKey(): Promise<string> {
    return this.unisat.getPublicKey();
  }

  async getAddressType(_address: string): Promise<BtcAddressType> {
    const address = await this.getWalletAddress();
    return detectBitcoinAddressType(address);
  }

  async signTransaction(psbtBase64: string, finalize?: boolean): Promise<string> {
    const effectiveFinalize = finalize ?? this.defaults?.defaultFinalize ?? false;
    // Unisat takes and returns PSBTs as hex.
    const psbtHex = Buffer.from(psbtBase64, 'base64').toString('hex');
    const signedHex = await this.unisat.signPsbt(psbtHex, { autoFinalized: effectiveFinalize });
    return signedHex;
  }

  async signEcdsaMessage(message: string): Promise<string> {
    return this.unisat.signMessage(message, 'ecdsa');
  }

  /** The wallet cannot sign BIP-322 for a legacy `1…` address, so that one gets a BIP-137 signature instead. */
  async signBip322Message(message: string): Promise<string> {
    const addressType = detectBitcoinAddressType(await this.getWalletAddress());
    return this.unisat.signMessage(message, usesBip322MessageSigning(addressType) ? 'bip322-simple' : 'ecdsa');
  }

  async sendBitcoin(toAddress: string, satoshis: bigint): Promise<string> {
    if (satoshis > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error(`Amount ${satoshis} satoshis exceeds safe integer range`);
    }
    return this.unisat.sendBitcoin(toAddress, Number(satoshis));
  }
}

export class UnisatXConnector extends BitcoinXConnector {
  private walletProvider: UnisatWalletProvider | undefined;

  constructor(defaults?: BitcoinWalletDefaults) {
    super('Unisat', 'unisat', defaults);
  }

  public static isAvailable(): boolean {
    return typeof window !== 'undefined' && !!window.unisat;
  }

  public override get isInstalled(): boolean {
    return UnisatXConnector.isAvailable();
  }

  public override get installUrl(): string {
    return WALLET_METADATA.unisat.installUrl;
  }

  public override get icon(): string {
    return WALLET_METADATA.unisat.icon;
  }

  async connect(): Promise<XAccount | undefined> {
    if (!window.unisat) {
      throw new Error('Unisat wallet is not installed');
    }

    const accounts = await window.unisat.requestAccounts();
    const address = accounts[0];
    if (!address) {
      console.warn('[UnisatXConnector] connect: requestAccounts returned no address');
      return undefined;
    }

    this.walletProvider = new UnisatWalletProvider(address, this.defaults);

    return {
      address,
      xChainType: 'BITCOIN',
    };
  }

  async disconnect(): Promise<void> {
    this.walletProvider = undefined;
  }

  getWalletProvider(): IBitcoinWalletProvider | undefined {
    return this.walletProvider;
  }

  recreateWalletProvider(xAccount: XAccount): IBitcoinWalletProvider | undefined {
    if (!xAccount.address) return undefined;
    return new UnisatWalletProvider(xAccount.address, this.defaults);
  }
}
