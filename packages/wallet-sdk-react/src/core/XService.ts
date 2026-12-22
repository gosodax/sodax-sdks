import type { ChainType, IXServiceBase, XToken } from '@sodax/types';
import type { IXConnector } from '@/types/interfaces.js';

/** Base class for per-chain services: holds the chain's wallet connectors and reads token balances. */
export abstract class XService implements IXServiceBase {
  public readonly xChainType: ChainType;

  private xConnectors: IXConnector[] = [];

  constructor(xChainType: ChainType) {
    this.xChainType = xChainType;
  }

  public async getBalance(address: string | undefined, xToken: XToken): Promise<bigint> {
    return 0n;
  }

  /** Balances keyed by token address. */
  public async getBalances(address: string | undefined, xTokens: readonly XToken[]): Promise<Record<string, bigint>> {
    if (!address) return {};

    const balancePromises = xTokens.map(async xToken => {
      const balance = await this.getBalance(address, xToken);
      return { address: xToken.address, balance };
    });

    const balances = await Promise.all(balancePromises);
    return balances.reduce<Record<string, bigint>>((acc, { address, balance }) => {
      acc[address] = balance;
      return acc;
    }, {});
  }

  public getXConnectors(): IXConnector[] {
    return this.xConnectors;
  }

  public setXConnectors(xConnectors: IXConnector[]): void {
    this.xConnectors = xConnectors;
  }

  public getXConnectorById(xConnectorId: string): IXConnector | undefined {
    return this.getXConnectors().find(xConnector => xConnector.id === xConnectorId);
  }
}
