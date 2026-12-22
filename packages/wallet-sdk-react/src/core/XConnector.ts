import type { ChainType } from '@sodax/types';
import type { XAccount } from '@/types/index.js';
import type { IXConnector } from '@/types/interfaces.js';

/** Base class for wallet connectors: handles connecting to and disconnecting from one wallet on one chain type. */

export abstract class XConnector implements IXConnector {
  public readonly xChainType: ChainType;

  public readonly name: string;

  public readonly _id: string;

  public readonly _icon?: string;

  constructor(xChainType: ChainType, name: string, id: string) {
    this.xChainType = xChainType;
    this.name = name;
    this._id = id;
  }

  /** Resolves to the connected account, or `undefined` when connection state arrives through a Hydrator instead. */
  abstract connect(): Promise<XAccount | undefined>;

  abstract disconnect(): Promise<void>;

  public get id(): string {
    return this._id;
  }

  public get icon(): string | undefined {
    return this._icon;
  }

  /**
   * Whether the backing wallet extension is installed. True by default: provider-managed chains only list installed
   * wallets. Extension-backed subclasses override it with a window probe.
   */
  public get isInstalled(): boolean {
    return true;
  }

  /** URL to install the wallet extension when missing. Subclasses override. */
  public get installUrl(): string | undefined {
    return undefined;
  }
}
