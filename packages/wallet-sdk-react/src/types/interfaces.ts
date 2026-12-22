import type { ChainType, IXServiceBase } from '@sodax/types';
import type { XAccount } from './account.js';

/** Depend on this instead of the concrete `XService` class. */
export interface IXService extends IXServiceBase {
  getXConnectors(): IXConnector[];
  getXConnectorById(xConnectorId: string): IXConnector | undefined;
}

/**
 * Wallet connector. `isInstalled` reads `window.*` on each access and does not subscribe, so it refreshes on re-render.
 */
export interface IXConnector {
  readonly xChainType: ChainType;
  readonly name: string;
  readonly _id: string;

  readonly _icon?: string;

  readonly id: string;
  readonly icon: string | undefined;

  readonly isInstalled: boolean;
  /** URL where users can install the wallet extension if missing. */
  readonly installUrl: string | undefined;

  connect(): Promise<XAccount | undefined>;
  disconnect(): Promise<void>;
}
