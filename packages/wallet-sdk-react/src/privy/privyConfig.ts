import type { PrivyClientConfig } from '@privy-io/react-auth';
import type { EvmChainKey } from '@sodax/types';
import type { PrivySourceContext } from '@/providers/evm/privySource.js';
import { SODAX_EVM_CHAINS } from '@/xchains/evm/EvmXService.js';

export type PrivyOptions = {
  /** Your Privy app id (dashboard.privy.io). Users and their wallets belong to this app. */
  appId: string;
  /** Privy app client id, for per-environment client settings. */
  clientId?: string;
  /** Chain the embedded wallet starts on. @default ChainKeys.SONIC_MAINNET */
  defaultChain?: EvmChainKey;
  /** Show Privy's signing confirmation UI. Omitted → your Privy dashboard setting applies. */
  showWalletUIs?: boolean;
  /**
   * On SDK disconnect, `'logout'` ends the Privy session (safe on shared devices); `'detach'` only drops the wallet, so
   * reconnecting needs no new code while the session lasts.
   *
   * @default 'logout'
   */
  disconnectBehavior?: 'logout' | 'detach';
  /** Privy modal theming. Its wallet list is always empty: other wallets come from the SDK's own list. */
  appearance?: Omit<NonNullable<PrivyClientConfig['appearance']>, 'walletList'>;
  /** Terms and privacy links shown in Privy's login modal. */
  legal?: PrivyClientConfig['legal'];
};

/**
 * Email login only, without Privy's own WalletConnect / Coinbase stack. Each chain sets `privyWalletOverride` because
 * the embedded wallet broadcasts through that RPC, not wagmi's transports.
 */
export function buildPrivyConfig(
  options: PrivyOptions,
  defaultChainId: number,
  ctx: PrivySourceContext,
): PrivyClientConfig {
  const supportedChains = SODAX_EVM_CHAINS.map(chain => {
    const url = ctx.rpcUrls[chain.id];
    return {
      ...chain,
      rpcUrls: { ...chain.rpcUrls, privyWalletOverride: { http: url ? [url] : chain.rpcUrls.default.http } },
    };
  });
  return {
    loginMethods: ['email'],
    appearance: { ...options.appearance, walletList: [] },
    externalWallets: { disableAllExternalWallets: true, walletConnect: { enabled: false } },
    embeddedWallets: {
      ethereum: { createOnLogin: 'users-without-wallets' },
      ...(options.showWalletUIs === undefined ? {} : { showWalletUIs: options.showWalletUIs }),
    },
    supportedChains,
    defaultChain: supportedChains.find(chain => chain.id === defaultChainId),
    ...(options.legal ? { legal: options.legal } : {}),
  };
}
