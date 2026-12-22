import { getAddress, getNetwork, getPublicKey, isInstalled, signMessage, submitTransaction } from '@gemwallet/api';
import type { GemWalletLike } from '@sodax/wallet-sdk-core';
import type { XAccount } from '@/types/index.js';
import { XConnector } from '@/core/index.js';

// Self-contained data URI (the XRPL mark) — avoids cross-origin/CORS image fetches.
const GEMWALLET_ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='16' fill='%233ea8ff'/%3E%3Cpath d='M9 10l7 6 7-6M9 22l7-6 7 6' fill='none' stroke='%23fff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";
const GEMWALLET_INSTALL_URL = 'https://gemwallet.app/';
const DETECT_ATTEMPTS = 5;
const DETECT_RETRY_DELAY_MS = 500;

/**
 * GemWallet connector for the XRP Ledger. `window.gemWallet` is only a detection flag, so every call goes through
 * `@gemwallet/api`.
 */
export class XrpXConnector extends XConnector {
  constructor() {
    super('XRP', 'GemWallet', 'GemWallet');
  }

  /**
   * Asks the extension whether it is installed; its answer sets the flag {@link isInstalled} reads. Retries, because
   * the content script loads at document idle and misses an earlier question.
   */
  public static async detect(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    for (let attempt = 1; attempt <= DETECT_ATTEMPTS; attempt++) {
      if ((await isInstalled()).result.isInstalled) return true;
      if (attempt < DETECT_ATTEMPTS) await new Promise(resolve => setTimeout(resolve, DETECT_RETRY_DELAY_MS));
    }
    return false;
  }

  async connect(): Promise<XAccount | undefined> {
    const installed = await isInstalled();
    if (!installed.result.isInstalled) {
      throw new Error('GemWallet is not installed. Install the extension and reload the page.');
    }

    // Prompts the user on first use; resolves with the connected classic address afterwards.
    const res = await getAddress();
    const address = res.result?.address;
    if (!address) {
      throw new Error('Could not connect an XRPL account. Approve the GemWallet popup and retry.');
    }
    return { address, xChainType: this.xChainType };
  }

  async disconnect(): Promise<void> {
    // GemWallet has no programmatic disconnect; clearing the app-side connection is enough.
  }

  public override get icon(): string {
    return GEMWALLET_ICON;
  }

  public override get isInstalled(): boolean {
    // Set by `@gemwallet/api` once {@link detect} hears from the extension.
    return typeof window !== 'undefined' && (window as unknown as { gemWallet?: boolean }).gemWallet === true;
  }

  public override get installUrl(): string | undefined {
    return GEMWALLET_INSTALL_URL;
  }

  /** GemWallet's API in the structural shape `XrpWalletProvider` expects. */
  public getGemWallet(): GemWalletLike {
    return {
      getAddress: () => getAddress(),
      getPublicKey: () => getPublicKey(),
      signMessage: (message: string, isHex?: boolean) => signMessage(message, isHex),
      submitTransaction: payload => submitTransaction(payload),
      submitTrustSet: payload => submitTransaction(payload),
      getNetwork: () => getNetwork(),
    };
  }
}
