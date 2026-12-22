import { XService } from '@/core/XService.js';
import {
  ChainGrpcWasmApi,
  ChainId as InjectiveChainId,
  IndexerGrpcAccountPortfolioApi,
  Network,
  getNetworkEndpoints,
} from '@sodax/injective-sdk';
import { MsgBroadcaster, WalletStrategy } from '@sodax/injective-sdk/wallet';
import type { InjectiveRpcConfig, XToken } from '@sodax/types';
import { mainnet } from 'wagmi/chains';

export class InjectiveXService extends XService {
  private static instance: InjectiveXService;

  public walletStrategy: WalletStrategy;
  public indexerGrpcAccountPortfolioApi: IndexerGrpcAccountPortfolioApi;
  public chainGrpcWasmApi: ChainGrpcWasmApi;
  public msgBroadcaster: MsgBroadcaster;

  private constructor(rpcConfig?: InjectiveRpcConfig) {
    super('INJECTIVE');

    const defaults = getNetworkEndpoints(Network.Mainnet);
    // Only `indexer` and `grpc` are overridable; the other endpoints keep the mainnet defaults.
    const endpoints = {
      ...defaults,
      indexer: rpcConfig?.indexer || defaults.indexer,
      grpc: rpcConfig?.grpc || defaults.grpc,
    };

    this.walletStrategy = new WalletStrategy({
      chainId: InjectiveChainId.Mainnet,
      strategies: {},
      evmOptions: {
        evmChainId: mainnet.id,
        rpcUrl: mainnet.rpcUrls.default.http[0],
      },
    });

    this.indexerGrpcAccountPortfolioApi = new IndexerGrpcAccountPortfolioApi(endpoints.indexer);
    this.chainGrpcWasmApi = new ChainGrpcWasmApi(endpoints.grpc);
    this.msgBroadcaster = new MsgBroadcaster({
      walletStrategy: this.walletStrategy,
      network: Network.Mainnet,
      endpoints,
    });
  }

  /** @param rpcConfig Applied on the first call only: the gRPC/Indexer clients are built once in the constructor. */
  public static getInstance(rpcConfig?: InjectiveRpcConfig): InjectiveXService {
    if (!InjectiveXService.instance) {
      InjectiveXService.instance = new InjectiveXService(rpcConfig);
    }
    return InjectiveXService.instance;
  }

  override async getBalance(address: string | undefined, xToken: XToken) {
    if (!address) return 0n;

    const portfolio = await this.indexerGrpcAccountPortfolioApi.fetchAccountPortfolioBalances(address);

    const xTokenAddress = xToken.address;

    const balance = portfolio.bankBalancesList.find(_balance => _balance.denom === xTokenAddress);
    if (balance) {
      return BigInt(balance.amount);
    }

    return 0n;
  }
}
