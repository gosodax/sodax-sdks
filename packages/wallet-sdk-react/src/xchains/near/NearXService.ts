import { XService } from '@/core/XService.js';
import type { XToken } from '@sodax/types';
import { NearConnector } from '@hot-labs/near-connect';
import { JsonRpcProvider } from 'near-api-js';
import { NEAR_DEFAULT_RPC_URL } from '@/constants.js';

export class NearXService extends XService {
  private static instance: NearXService;

  public walletSelector: NearConnector;
  public rpcUrl: string;

  /** @param rpcUrl Used for balance reads only: `walletSelector` accepts just a network name and picks its own RPC. */
  private constructor(rpcUrl: string = NEAR_DEFAULT_RPC_URL) {
    super('NEAR');

    this.rpcUrl = rpcUrl;
    this.walletSelector = new NearConnector({
      network: 'mainnet',
      logger: console,
      autoConnect: true,
      excludedWallets: ['okx-wallet'],
    });
  }

  /** @param rpcUrl Re-applied on every call: no persistent client holds it, so it can change at runtime. */
  public static getInstance(rpcUrl?: string): NearXService {
    if (!NearXService.instance) {
      NearXService.instance = new NearXService(rpcUrl);
    } else if (rpcUrl) {
      NearXService.instance.rpcUrl = rpcUrl;
    }
    return NearXService.instance;
  }

  override async getBalance(address: string | undefined, xToken: XToken): Promise<bigint> {
    const provider = new JsonRpcProvider({ url: this.rpcUrl });

    if (xToken.symbol === 'NEAR') {
      const account = await provider.viewAccount({ accountId: address ?? '' });
      return BigInt(account.amount);
    }

    // NEP-141 token contract.

    const res = await provider.callFunction<number>({
      contractId: xToken.address,
      method: 'ft_balance_of',
      args: { account_id: address },
    });
    return BigInt(res ?? 0);
  }
}
