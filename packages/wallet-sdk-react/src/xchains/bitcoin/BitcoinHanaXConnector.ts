import { Buffer } from 'buffer';
import type { XAccount } from '@/types/index.js';
import {
  detectBitcoinAddressType,
  type IBitcoinWalletProvider,
  type BtcAddressType,
  type BtcWalletAddressType,
} from '@sodax/types';
import type { BitcoinWalletDefaults } from '@sodax/wallet-sdk-core';
import type { AddressPurpose } from 'sats-connect';
import { WALLET_METADATA } from '@/constants.js';
import { toAddressPurpose } from './addressPurpose.js';
import { BitcoinXConnector } from './BitcoinXConnector.js';
import { countPsbtInputs } from './countPsbtInputs.js';

// Detected by structural assertion, not a `declare global` Window augmentation:
// apps/demo augments window.hanaWallet with a different shape, which would clash.
type HanaBitcoinWindow = { hanaWallet?: { bitcoin?: unknown } };

// Passed to every sats-connect request, which would otherwise reach another installed wallet such as Xverse.
const HANA_PROVIDER_ID = 'hanaWallet.bitcoin';

interface SignPsbtResult {
  psbt: string;
}

interface GetAccountsResult {
  address: string;
  publicKey: string;
  purpose: string;
  addressType: string;
}

interface SignMessageResult {
  signature: string;
}

class BitcoinHanaWalletProvider implements IBitcoinWalletProvider {
  readonly chainType = 'BITCOIN' as const;
  private address: string;
  private publicKey: string;
  private readonly defaults: BitcoinWalletDefaults | undefined;

  constructor(address: string, publicKey: string, defaults?: BitcoinWalletDefaults) {
    this.address = address;
    this.publicKey = publicKey;
    this.defaults = defaults;
  }

  async getWalletAddress(): Promise<string> {
    return this.address;
  }

  async getPublicKey(): Promise<string> {
    return this.publicKey;
  }

  async getAddressType(_address: string): Promise<BtcAddressType> {
    return detectBitcoinAddressType(this.address);
  }

  async signTransaction(psbtBase64: string, finalize?: boolean): Promise<string> {
    const effectiveFinalize = finalize ?? this.defaults?.defaultFinalize ?? false;
    const { request } = await import('sats-connect');

    const inputCount = countPsbtInputs(psbtBase64);
    const signingIndexes = Array.from({ length: inputCount }, (_, i) => i);

    const response = await request(
      'signPsbt',
      {
        psbt: psbtBase64,
        broadcast: false,
        signInputs: {
          [this.address]: signingIndexes,
        },
      },
      HANA_PROVIDER_ID,
    );

    if (response.status === 'error') {
      throw new Error(response.error?.message || 'Hana PSBT signing failed');
    }

    const result = response.result as SignPsbtResult;

    if (effectiveFinalize) {
      return Buffer.from(result.psbt, 'base64').toString('hex');
    }

    return result.psbt;
  }

  async signEcdsaMessage(message: string): Promise<string> {
    const { MessageSigningProtocols, request } = await import('sats-connect');

    const response = await request(
      'signMessage',
      {
        address: this.address,
        message,
        protocol: MessageSigningProtocols.ECDSA,
      },
      HANA_PROVIDER_ID,
    );

    if (response.status === 'error') {
      throw new Error(response.error?.message || 'Hana ECDSA signing failed');
    }

    return (response.result as SignMessageResult).signature;
  }

  async signBip322Message(message: string): Promise<string> {
    const { MessageSigningProtocols, request } = await import('sats-connect');

    const response = await request(
      'signMessage',
      {
        address: this.address,
        message,
        protocol: MessageSigningProtocols.BIP322,
      },
      HANA_PROVIDER_ID,
    );

    if (response.status === 'error') {
      throw new Error(response.error?.message || 'Hana BIP322 signing failed');
    }

    return (response.result as SignMessageResult).signature;
  }

  async sendBitcoin(toAddress: string, satoshis: bigint): Promise<string> {
    const { request } = await import('sats-connect');

    const response = await request(
      'sendTransfer',
      {
        recipients: [
          {
            address: toAddress,
            amount: Number(satoshis),
          },
        ],
      },
      HANA_PROVIDER_ID,
    );

    if (response.status === 'error') {
      throw new Error(response.error?.message || 'Hana sendTransfer failed');
    }

    return (response.result as { txid: string }).txid;
  }
}

const HANA_ADDRESS_TYPE_KEY = 'hana-address-type';

export class BitcoinHanaXConnector extends BitcoinXConnector {
  private walletProvider: BitcoinHanaWalletProvider | undefined;

  /** Address purpose used when connecting. Taproot (Ordinals) by default, as in v2, so a returning user keeps their address. */
  public addressPurpose: AddressPurpose;

  constructor(defaults?: BitcoinWalletDefaults) {
    // Brand matching relies on the `hana` substring, so the chain suffix is safe.
    super('Hana Wallet', 'hana-bitcoin', defaults);
    const saved = typeof window !== 'undefined' ? localStorage.getItem(HANA_ADDRESS_TYPE_KEY) : null;
    this.addressPurpose = toAddressPurpose(saved === 'segwit' ? 'segwit' : 'taproot');
  }

  /** Set address purpose and persist to localStorage. */
  public setAddressPurpose(type: BtcWalletAddressType): void {
    this.addressPurpose = toAddressPurpose(type);
    if (typeof window !== 'undefined') {
      localStorage.setItem(HANA_ADDRESS_TYPE_KEY, type);
    }
  }

  public static isAvailable(): boolean {
    if (typeof window === 'undefined') return false;
    return !!(window as HanaBitcoinWindow).hanaWallet?.bitcoin;
  }

  public override get isInstalled(): boolean {
    return BitcoinHanaXConnector.isAvailable();
  }

  public override get installUrl(): string {
    return WALLET_METADATA.hana.installUrl;
  }

  public override get icon(): string {
    return WALLET_METADATA.hana.icon;
  }

  async connect(): Promise<XAccount | undefined> {
    if (!BitcoinHanaXConnector.isAvailable()) {
      throw new Error('Hana wallet is not installed');
    }

    const { request } = await import('sats-connect');

    const response = await request(
      'getAccounts',
      {
        purposes: [this.addressPurpose],
        message: 'Connect to Sodax',
      },
      HANA_PROVIDER_ID,
    );

    if (response.status === 'error') {
      throw new Error(response.error?.message || 'Hana connection failed');
    }

    const accounts = response.result as GetAccountsResult[];
    const paymentAccount = accounts.find(a => a.purpose === this.addressPurpose) || accounts[0];

    if (!paymentAccount) return undefined;

    this.walletProvider = new BitcoinHanaWalletProvider(
      paymentAccount.address,
      paymentAccount.publicKey,
      this.defaults,
    );

    return {
      address: paymentAccount.address,
      publicKey: paymentAccount.publicKey,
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
    if (!xAccount.address || !xAccount.publicKey) return undefined;
    return new BitcoinHanaWalletProvider(xAccount.address, xAccount.publicKey, this.defaults);
  }
}
