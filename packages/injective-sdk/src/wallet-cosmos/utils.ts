import { Wallet } from '../wallet-base/enums.js';

const getGlobal = (...path: string[]): unknown => {
  let value: unknown = typeof window === 'undefined' ? undefined : window;
  for (const key of path) {
    value = typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
  }
  return value;
};

/** Whether the Cosmos wallet's browser extension has injected its global. */
export const isCosmosWalletInstalled = (wallet: Wallet): boolean => {
  switch (wallet) {
    case Wallet.Keplr:
      return getGlobal('keplr') !== undefined;
    case Wallet.Ninji:
      return getGlobal('ninji') !== undefined;
    case Wallet.Leap:
      return getGlobal('leap') !== undefined;
    case Wallet.OWallet:
      return getGlobal('oWallet') !== undefined;
    case Wallet.Cosmostation:
      return getGlobal('cosmostation', 'providers', 'keplr') !== undefined;
    default:
      return false;
  }
};
