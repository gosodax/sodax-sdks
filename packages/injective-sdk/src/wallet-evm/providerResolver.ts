import { Wallet } from '../wallet-base/enums.js';
import type { BrowserEip1193Provider, EIP6963ProviderDetail } from '../wallet-base/types.js';

const EIP6963_REQUEST_TIMEOUT = 250;

type ProviderCache = Partial<Record<Wallet, BrowserEip1193Provider>>;

const eip6963Providers: ProviderCache = {};

const walletProviderMetadata: Partial<Record<Wallet, { names: string[]; rdns: string[] }>> = {
  [Wallet.Metamask]: { names: ['metamask'], rdns: ['io.metamask', 'io.metamask.flask'] },
  [Wallet.Rabby]: { names: ['rabby', 'rabby wallet'], rdns: ['io.rabby'] },
  [Wallet.Rainbow]: { names: ['rainbow', 'rainbow wallet'], rdns: ['me.rainbow'] },
  [Wallet.Phantom]: { names: ['phantom', 'phantom wallet'], rdns: ['app.phantom'] },
  [Wallet.OkxWallet]: { names: ['okx', 'okx wallet', 'okxwallet'], rdns: ['com.okex.wallet'] },
  [Wallet.BitGet]: { names: ['bitget', 'bitget wallet', 'bitkeep'], rdns: ['com.bitget.web3', 'com.bitget.wallet'] },
  [Wallet.TrustWallet]: {
    names: ['trust', 'trust wallet', 'trustwallet'],
    rdns: ['com.trustwallet.app', 'com.trustwallet'],
  },
  [Wallet.KeplrEvm]: {
    names: ['keplr', 'keplr wallet', 'keplr-evm'],
    rdns: ['app.keplr', 'io.keplr', 'io.keplr.wallet'],
  },
};

const legacyProviderInitializedEvents: Partial<Record<Wallet, string>> = {
  [Wallet.Metamask]: 'ethereum#initialized',
  [Wallet.Rabby]: 'rabby#initialized',
  [Wallet.Rainbow]: 'rainbow#initialized',
  [Wallet.Phantom]: 'phantom#initialized',
  [Wallet.OkxWallet]: 'okxwallet#initialized',
  [Wallet.BitGet]: 'bitkeep#initialized',
  [Wallet.TrustWallet]: 'trustwallet#initialized',
  [Wallet.KeplrEvm]: 'keplr#initialized',
};

const competingMetaMaskFlags = [
  'isRabby',
  'isRainbow',
  'isPhantom',
  'isOkxWallet',
  'isTrustWallet',
  'isTrust',
  'isKeplr',
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isProvider = (value: unknown): value is BrowserEip1193Provider =>
  isRecord(value) && typeof value.request === 'function' && typeof value.on === 'function';

const asProvider = (value: unknown): BrowserEip1193Provider | undefined => (isProvider(value) ? value : undefined);

const isProviderDetail = (value: unknown): value is EIP6963ProviderDetail =>
  isRecord(value) && isRecord(value.info) && isProvider(value.provider);

const getGlobal = (...path: string[]): unknown => {
  let value: unknown = typeof window === 'undefined' ? undefined : window;
  for (const key of path) {
    value = isRecord(value) ? value[key] : undefined;
  }
  return value;
};

const normalize = (value?: string) => value?.toLowerCase().trim() || '';

const isWallet = (key: string): key is Wallet => key in walletProviderMetadata;

const providerMatchesWallet = (provider: BrowserEip1193Provider | undefined, wallet: Wallet): boolean => {
  if (!provider) {
    return false;
  }

  switch (wallet) {
    case Wallet.Metamask:
      return Boolean(provider.isMetaMask) && !competingMetaMaskFlags.some(flag => Boolean(provider[flag]));
    case Wallet.Rabby:
      return Boolean(provider.isRabby);
    case Wallet.Rainbow:
      return Boolean(provider.isRainbow);
    case Wallet.Phantom:
      return Boolean(provider.isPhantom);
    case Wallet.OkxWallet:
      return Boolean(provider.isOkxWallet);
    case Wallet.BitGet:
      return Boolean(provider.isBitKeep || provider.isBitGet);
    case Wallet.TrustWallet:
      return Boolean(provider.isTrustWallet || provider.isTrust);
    case Wallet.KeplrEvm:
      return Boolean(provider.isKeplr);
    default:
      return false;
  }
};

const getWalletFromEip6963ProviderDetail = (detail: EIP6963ProviderDetail): Wallet | undefined => {
  const rdns = normalize(detail.info.rdns);
  const name = normalize(detail.info.name);
  const entries = Object.entries(walletProviderMetadata);
  const match =
    entries.find(([, metadata]) => metadata?.rdns.some(value => normalize(value) === rdns)) ??
    entries.find(([, metadata]) => metadata?.names.some(value => normalize(value) === name));
  const key = match?.[0];

  return key !== undefined && isWallet(key) ? key : undefined;
};

const registerEip6963Provider = (detail: unknown, providerCache?: ProviderCache): Wallet | undefined => {
  if (!isProviderDetail(detail)) {
    return undefined;
  }

  const wallet = getWalletFromEip6963ProviderDetail(detail);

  if (!wallet) {
    return undefined;
  }

  eip6963Providers[wallet] = detail.provider;

  if (providerCache) {
    providerCache[wallet] = detail.provider;
  }

  return wallet;
};

const announcementDetail = (event: Event): unknown => (event instanceof CustomEvent ? event.detail : undefined);

/** Caches every EIP-6963 announcement into `providerCache` for the lifetime of the page. */
export const listenForEip6963Providers = (providerCache?: ProviderCache): void => {
  if (typeof window === 'undefined') {
    return;
  }

  window.addEventListener('eip6963:announceProvider', event =>
    registerEip6963Provider(announcementDetail(event), providerCache),
  );
};

export const requestEip6963Providers = (): void => {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(new Event('eip6963:requestProvider'));
};

const requestEip6963Provider = (
  wallet: Wallet,
  providerCache?: ProviderCache,
  timeout = EIP6963_REQUEST_TIMEOUT,
): Promise<BrowserEip1193Provider | undefined> => {
  if (typeof window === 'undefined' || timeout <= 0) {
    return Promise.resolve(undefined);
  }

  return new Promise(resolve => {
    let resolved = false;

    const resolveProvider = () => {
      if (resolved) {
        return;
      }
      resolved = true;
      window.removeEventListener('eip6963:announceProvider', handleAnnouncement);
      clearTimeout(timeoutId);
      resolve(providerCache?.[wallet] || eip6963Providers[wallet]);
    };

    const handleAnnouncement = (event: Event) => {
      if (registerEip6963Provider(announcementDetail(event), providerCache) === wallet) {
        resolveProvider();
      }
    };

    window.addEventListener('eip6963:announceProvider', handleAnnouncement);
    const timeoutId = setTimeout(resolveProvider, timeout);
    requestEip6963Providers();
  });
};

const getWalletGlobalProvider = (wallet: Wallet): BrowserEip1193Provider | undefined => {
  switch (wallet) {
    case Wallet.Rabby:
      return asProvider(getGlobal('rabby'));
    case Wallet.Rainbow:
      return asProvider(getGlobal('rainbow'));
    case Wallet.Phantom:
      return asProvider(getGlobal('phantom', 'ethereum'));
    case Wallet.OkxWallet:
      return asProvider(getGlobal('okxwallet'));
    case Wallet.BitGet:
      return asProvider(getGlobal('bitkeep', 'ethereum'));
    case Wallet.TrustWallet:
      return asProvider(getGlobal('trustWallet'));
    case Wallet.KeplrEvm:
      return asProvider(getGlobal('keplr', 'ethereum'));
    default:
      return undefined;
  }
};

const providerList = (value: unknown): BrowserEip1193Provider[] =>
  Array.isArray(value) ? value.filter(isProvider) : [];

const getLegacyEvmProvider = (wallet: Wallet): BrowserEip1193Provider | undefined => {
  const walletGlobalProvider = getWalletGlobalProvider(wallet);

  if (walletGlobalProvider) {
    return walletGlobalProvider;
  }

  const ethereum = asProvider(getGlobal('ethereum'));
  const providers = new Set([...providerList(ethereum?.providers), ...providerList(getGlobal('providers'))]);
  const providerFromArray = [...providers].find(provider => providerMatchesWallet(provider, wallet));

  if (providerFromArray) {
    return providerFromArray;
  }

  return providerMatchesWallet(ethereum, wallet) ? ethereum : undefined;
};

const resolveEvmProvider = async (
  wallet: Wallet,
  { providerCache, requestEip6963 = true }: { providerCache?: ProviderCache; requestEip6963?: boolean } = {},
): Promise<BrowserEip1193Provider | undefined> => {
  if (!(wallet in walletProviderMetadata)) {
    return undefined;
  }

  const cachedProvider = providerCache?.[wallet] || eip6963Providers[wallet];

  if (cachedProvider) {
    return cachedProvider;
  }

  if (requestEip6963) {
    const announcedProvider = await requestEip6963Provider(wallet, providerCache);

    if (announcedProvider) {
      return announcedProvider;
    }
  }

  return getLegacyEvmProvider(wallet);
};

/**
 * Resolves a wallet's EIP-1193 provider: EIP-6963 announcement first, then the wallet's legacy globals, then waits
 * up to `timeout` ms for the wallet's `#initialized` event.
 */
export const getEvmProviderWithFallback = async (
  wallet: Wallet,
  { providerCache, timeout = 3000 }: { providerCache?: ProviderCache; timeout?: number } = {},
): Promise<BrowserEip1193Provider | undefined> => {
  const provider = await resolveEvmProvider(wallet, { providerCache });

  if (provider) {
    return provider;
  }

  const eventName = legacyProviderInitializedEvents[wallet];

  if (typeof window === 'undefined' || !eventName) {
    return undefined;
  }

  return new Promise(resolve => {
    const handleInitialization = async () => {
      clearTimeout(timeoutId);
      resolve(await resolveEvmProvider(wallet, { providerCache, requestEip6963: false }));
    };

    window.addEventListener(eventName, handleInitialization, { once: true });
    const timeoutId = setTimeout(() => {
      window.removeEventListener(eventName, handleInitialization);
      resolve(undefined);
    }, timeout);
  });
};
