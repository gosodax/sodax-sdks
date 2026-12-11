import { logger } from '../logger';
import { callSigner, createDevWalletProvider, type DevWalletInfo, parseDevWalletInfo } from './provider';

const DEFAULT_SIGNER_URL = 'http://127.0.0.1:9010';
const ICON =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"%3E%3Crect width="32" height="32" rx="8" fill="%23f59e0b"/%3E%3Ctext x="16" y="21" font-size="13" font-family="sans-serif" text-anchor="middle" fill="white"%3EDEV%3C/text%3E%3C/svg%3E';

/**
 * Announces the local dev wallet over EIP-6963 so the wallet modal lists it. Needs the signer
 * (`pnpm dev-wallet`) running; without it the wallet is not announced. See AGENTS.md "Dev wallet".
 */
export async function installDevWallet(): Promise<void> {
  const url = import.meta.env.VITE_SODAX_DEV_WALLET_URL || DEFAULT_SIGNER_URL;
  let info: DevWalletInfo;
  try {
    info = parseDevWalletInfo(await callSigner(url, 'dev_wallet_info', []));
  } catch (error) {
    logger.warn(`Dev wallet signer not reachable at ${url}; start it with \`pnpm dev-wallet\`.`, error);
    return;
  }
  // scripts/dev-wallet/check-leaks.mjs fails a production build that contains this rdns.
  const detail = Object.freeze({
    info: { uuid: crypto.randomUUID(), name: 'SODAX Dev Wallet', icon: ICON, rdns: 'com.sodax.devwallet' },
    provider: createDevWalletProvider({ url, ...info }),
  });
  const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
  window.addEventListener('eip6963:requestProvider', announce);
  announce();
}
