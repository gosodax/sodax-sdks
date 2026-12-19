import { ChainKeys } from '@sodax/dapp-kit';
import type { PrivySource } from '@sodax/wallet-sdk-react';
import { effectivePrivyAppId, loadSodaxSettings } from './lib/sodaxSettings';

/**
 * "Email (Privy)" is opt-in: set the Privy app id in Sodax Settings or `VITE_PRIVY_APP_ID` (see `example.env`).
 * Unset, the Privy chunk is never loaded.
 */
export async function loadPrivySource(): Promise<PrivySource | undefined> {
  const appId = effectivePrivyAppId(loadSodaxSettings());
  if (!appId) return undefined;
  const { privy } = await import('@sodax/wallet-sdk-react/privy');
  // Testers reconnect without a new code; `'logout'` (the default) suits shared devices.
  // Privy's own confirmations on: a send then resolves only once the user closes its success screen ("All done").
  // The app pays gas for sends from Base; its Privy app needs sponsorship and Base enabled.
  return privy({ appId, disconnectBehavior: 'detach', showWalletUIs: true, sponsorGas: [ChainKeys.BASE_MAINNET] });
}

/** Privy renders its modal (login, confirmations, MFA) in `#privy-dialog`, outside the demo's dialogs and sheets. */
export function isInPrivyDialog(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('#privy-dialog') !== null;
}
