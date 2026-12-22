import { XConnector } from '@/core/index.js';
import type { XAccount } from '@/types/index.js';
import type { IBitcoinWalletProvider } from '@sodax/types';
import type { BitcoinWalletDefaults } from '@sodax/wallet-sdk-core';
import { BitcoinXService } from './BitcoinXService.js';

/** `defaults` is forwarded to each subclass's wallet provider; `defaultFinalize` applies when `finalize` is omitted. */
export abstract class BitcoinXConnector extends XConnector {
  protected readonly defaults: BitcoinWalletDefaults | undefined;

  constructor(name: string, id: string, defaults?: BitcoinWalletDefaults) {
    super('BITCOIN', name, id);
    this.defaults = defaults;
  }

  getXService(): BitcoinXService {
    return BitcoinXService.getInstance();
  }

  abstract override connect(): Promise<XAccount | undefined>;
  abstract override disconnect(): Promise<void>;

  /** Available only after `connect()`. */
  abstract getWalletProvider(): IBitcoinWalletProvider | undefined;

  /** Rebuilds the provider from the stored account after a page reload, without a wallet popup. */
  abstract recreateWalletProvider(xAccount: XAccount): IBitcoinWalletProvider | undefined;
}
