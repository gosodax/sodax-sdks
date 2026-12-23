import { Buffer } from 'buffer';
import {
  ecc,
  type ECPairInterface,
  KeyPair,
  p2pkh,
  p2sh,
  p2tr,
  p2wpkh,
  signBip322Message,
  signEcdsaRecoverable,
  taggedHash,
} from '@sodax/bitcoin-sdk';
import { detectBitcoinAddressType, type BtcAddressType, type IBitcoinWalletProvider } from '@sodax/types';
import type { networks, Payment } from 'bitcoinjs-lib';
import { initEccLib } from 'bitcoinjs-lib/src/ecc_lib.js';
import { bitcoin, testnet } from 'bitcoinjs-lib/src/networks.js';
import { keccak256 } from 'viem';
import { BaseWalletProvider } from '../BaseWalletProvider.js';
import type {
  BitcoinBrowserWallet,
  BitcoinNetwork,
  BitcoinPkWallet,
  BitcoinWalletConfig,
  BitcoinWalletDefaults,
  PrivateKeyBitcoinWalletConfig,
} from './types.js';

// Apps that share this bitcoinjs-lib copy rely on it being set up. Its self-check needs a global Buffer.
initEccLib(ecc, { DANGER_DO_NOT_VERIFY_ECCLIB: true });

const DEFAULT_ADDRESS_TYPE: BtcAddressType = 'P2WPKH';
const DEFAULT_FINALIZE = true;

export class BitcoinWalletError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BitcoinWalletError';
  }
}

function isPkConfig(config: BitcoinWalletConfig): config is PrivateKeyBitcoinWalletConfig {
  return config.type === 'PRIVATE_KEY';
}

type PkWallet = BitcoinPkWallet & { keyPair: KeyPair };

function isPkWallet(wallet: PkWallet | BitcoinBrowserWallet): wallet is PkWallet {
  return wallet.type === 'PRIVATE_KEY';
}

const NETWORKS: Record<BitcoinNetwork, networks.Network> = {
  TESTNET: testnet,
  MAINNET: bitcoin,
};

export class BitcoinWalletProvider extends BaseWalletProvider<BitcoinWalletDefaults> implements IBitcoinWalletProvider {
  public readonly chainType = 'BITCOIN' as const;
  private readonly wallet: PkWallet | BitcoinBrowserWallet;
  private readonly network: networks.Network;

  constructor(config: BitcoinWalletConfig) {
    super(config.defaults);
    this.network = NETWORKS[config.network];

    if (isPkConfig(config)) {
      const keyHex = config.privateKey.startsWith('0x') ? config.privateKey.slice(2) : config.privateKey;
      const keyPair = new KeyPair(Buffer.from(keyHex, 'hex'), this.network);

      this.wallet = {
        type: 'PRIVATE_KEY',
        keyPair,
        addressType: config.addressType ?? DEFAULT_ADDRESS_TYPE,
      };
      return;
    }

    this.wallet = { type: 'BROWSER_EXTENSION', walletsKit: config.walletsKit };
  }

  async getWalletAddress(): Promise<string> {
    if (isPkWallet(this.wallet)) {
      const payment = this.getPayment(this.wallet.keyPair, this.wallet.addressType);

      if (!payment.address) {
        throw new BitcoinWalletError('Failed to derive address');
      }
      return payment.address;
    }

    const accounts = await this.wallet.walletsKit.getAccounts();

    const address = accounts?.[0];
    if (!address) {
      throw new BitcoinWalletError('No wallet accounts found');
    }

    return address;
  }

  /**
   * Public key as hex. Private-key mode returns the 32-byte x-only key for P2TR and the 33-byte compressed key
   * otherwise.
   */
  async getPublicKey(): Promise<string> {
    if (isPkWallet(this.wallet)) {
      if (this.wallet.addressType === 'P2TR') {
        return this.wallet.keyPair.xOnlyPublicKey.toString('hex');
      }
      return this.wallet.keyPair.publicKey.toString('hex');
    }

    return this.wallet.walletsKit.getPublicKey();
  }

  async getAddressType(address: string): Promise<BtcAddressType> {
    return detectBitcoinAddressType(address);
  }

  /** Signs a base64 PSBT and returns the transaction hex. */
  async signTransaction(psbtBase64: string, finalize?: boolean): Promise<string> {
    const finalizeFlag = finalize ?? this.defaults.defaultFinalize ?? DEFAULT_FINALIZE;
    return this.doSignTransaction(psbtBase64, finalizeFlag);
  }

  private async doSignTransaction(psbtBase64: string, finalize: boolean): Promise<string> {
    if (isPkWallet(this.wallet)) {
      const { Psbt } = await import('bitcoinjs-lib');
      const psbt = Psbt.fromBase64(psbtBase64, { network: this.network });

      if (this.wallet.addressType === 'P2TR' && finalize) {
        const tweakedKey = this.wallet.keyPair.tweak(taggedHash('TapTweak', this.wallet.keyPair.xOnlyPublicKey));
        psbt.signAllInputs(tweakedKey);
      } else {
        psbt.signAllInputs(this.wallet.keyPair);
      }
      if (!finalize) {
        return psbt.toBase64();
      }
      psbt.finalizeAllInputs();
      return psbt.extractTransaction().toHex();
    }

    const { psbtHex: signedPsbt } = await this.wallet.walletsKit.signPsbt(psbtBase64);
    if (!finalize) {
      return signedPsbt;
    }
    const { Psbt } = await import('bitcoinjs-lib');
    const psbt = Psbt.fromHex(signedPsbt, { network: this.network });
    return psbt.extractTransaction().toHex();
  }

  /** ECDSA over keccak256(message), as cross-chain withdrawals require. Not Bitcoin's standard double-SHA256. */
  async signEcdsaMessage(message: string): Promise<string> {
    if (isPkWallet(this.wallet)) {
      const hash = Buffer.from(keccak256(Buffer.from(message)).slice(2), 'hex');
      const { signature, recovery } = signEcdsaRecoverable(hash, this.wallet.keyPair.privateKey);
      return Buffer.from([...signature, recovery]).toString('hex');
    }
    return this.wallet.walletsKit.signEcdsaMessage(message);
  }

  async signBip322Message(message: string): Promise<string> {
    if (isPkWallet(this.wallet)) {
      return signBip322Message(this.wallet.keyPair, this.wallet.addressType, message);
    }
    return this.wallet.walletsKit.signBip322Message(message);
  }

  public getPayment(keyPair: ECPairInterface, addressType: BtcAddressType): Payment {
    switch (addressType) {
      case 'P2PKH':
        return p2pkh({
          pubkey: keyPair.publicKey,
          network: this.network,
        });

      case 'P2SH':
        return p2sh({
          redeem: p2wpkh({
            pubkey: keyPair.publicKey,
            network: this.network,
          }),
          network: this.network,
        });

      case 'P2WPKH':
        return p2wpkh({
          pubkey: keyPair.publicKey,
          network: this.network,
        });

      case 'P2TR':
        return p2tr({
          internalPubkey: keyPair.publicKey.slice(1, 33),
          network: this.network,
        });

      default:
        throw new BitcoinWalletError(`Unsupported address type: ${addressType}`);
    }
  }

  async sendBitcoin(toAddress: string, satoshis: bigint): Promise<string> {
    if (isPkWallet(this.wallet)) {
      throw new BitcoinWalletError('sendBitcoin not implemented for PRIVATE_KEY wallet');
    }

    if (!this.wallet.walletsKit.sendBitcoin) {
      throw new BitcoinWalletError('sendBitcoin not supported by this browser extension');
    }

    return this.wallet.walletsKit.sendBitcoin(toAddress, Number(satoshis));
  }
}
