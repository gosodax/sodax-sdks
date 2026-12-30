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

// OKX Bitcoin wallet window API types
interface OKXBitcoinWallet {
  getAccounts(): Promise<string[]>;
  getPublicKey(): Promise<string>;
  signPsbt(psbtHex: string, options?: { autoFinalized?: boolean }): Promise<string>;
  signMessage(message: string, type?: 'bip322-simple' | 'ecdsa'): Promise<string>;
  connect(): Promise<{ address: string; publicKey: string }>;
  sendBitcoin(toAddress: string, satoshis: number): Promise<string>;
}

declare global {
  interface Window {
    okxwallet?: {
      bitcoin?: OKXBitcoinWallet;
    };
  }
}

class OKXWalletProvider implements IBitcoinWalletProvider {
  readonly chainType = 'BITCOIN' as const;
  private cachedAddress: string;
  private readonly defaults: BitcoinWalletDefaults | undefined;

  constructor(address: string, defaults?: BitcoinWalletDefaults) {
    this.cachedAddress = address;
    this.defaults = defaults;
  }

  // Lazy resolve so the provider can be constructed before the extension finishes injecting `window.okxwallet` (post-refresh rehydrate path).
  private get okx(): OKXBitcoinWallet {
    const o = window.okxwallet?.bitcoin;
    if (!o) throw new Error('OKX wallet not available');
    return o;
  }

  async getWalletAddress(): Promise<string> {
    try {
      const accounts = await this.okx.getAccounts();
      if (accounts[0]) this.cachedAddress = accounts[0];
    } catch {
      // wallet locked — fall through to cached address
    }
    return this.cachedAddress;
  }

  async getPublicKey(): Promise<string> {
    return this.okx.getPublicKey();
  }

  async getAddressType(_address: string): Promise<BtcAddressType> {
    const address = await this.getWalletAddress();
    return detectBitcoinAddressType(address);
  }

  async signTransaction(psbtBase64: string, finalize?: boolean): Promise<string> {
    const effectiveFinalize = finalize ?? this.defaults?.defaultFinalize ?? false;
    const psbtHex = Buffer.from(psbtBase64, 'base64').toString('hex');
    return this.okx.signPsbt(psbtHex, { autoFinalized: effectiveFinalize });
  }

  async signEcdsaMessage(message: string): Promise<string> {
    return this.okx.signMessage(message, 'ecdsa');
  }

  /** The wallet cannot sign BIP-322 for a legacy `1…` address, so that one gets a BIP-137 signature instead. */
  async signBip322Message(message: string): Promise<string> {
    const addressType = detectBitcoinAddressType(await this.getWalletAddress());
    return this.okx.signMessage(message, usesBip322MessageSigning(addressType) ? 'bip322-simple' : 'ecdsa');
  }

  async sendBitcoin(toAddress: string, satoshis: bigint): Promise<string> {
    if (satoshis > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error(`Amount ${satoshis} satoshis exceeds safe integer range`);
    }
    return this.okx.sendBitcoin(toAddress, Number(satoshis));
  }
}

export class OKXXConnector extends BitcoinXConnector {
  private walletProvider: OKXWalletProvider | undefined;

  constructor(defaults?: BitcoinWalletDefaults) {
    super('OKX Wallet', 'okx-bitcoin', defaults);
  }

  public static isAvailable(): boolean {
    return typeof window !== 'undefined' && !!window.okxwallet?.bitcoin;
  }

  public override get isInstalled(): boolean {
    return OKXXConnector.isAvailable();
  }

  public override get installUrl(): string {
    return WALLET_METADATA.okx.installUrl;
  }

  public override get icon(): string {
    return WALLET_METADATA.okx.icon;
  }

  async connect(): Promise<XAccount | undefined> {
    const okx = window.okxwallet?.bitcoin;
    if (!okx) {
      throw new Error('OKX wallet is not installed');
    }

    const { address } = await okx.connect();
    if (!address) {
      console.warn('[OKXXConnector] connect: okx.connect() returned no address');
      return undefined;
    }

    this.walletProvider = new OKXWalletProvider(address, this.defaults);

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
    return new OKXWalletProvider(xAccount.address, this.defaults);
  }
}
