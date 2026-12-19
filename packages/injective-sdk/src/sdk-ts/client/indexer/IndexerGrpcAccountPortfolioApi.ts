import {
  AccountPortfolioBalancesRequest,
  type AccountPortfolioBalancesResponse,
  InjectivePortfolioRPC,
} from '../../../proto/indexer/injective_portfolio_rpc_pb.js';
import { BaseGrpcConsumer } from '../base/BaseGrpcConsumer.js';

export interface AccountPortfolioBalances {
  accountAddress: string;
  bankBalancesList: { denom: string; amount: string }[];
}

/** Indexer portfolio API: bank balances of an account. Upstream also returns subaccount balances. */
export class IndexerGrpcAccountPortfolioApi extends BaseGrpcConsumer {
  protected module = 'indexer-account-portfolio';

  async fetchAccountPortfolioBalances(address: string): Promise<AccountPortfolioBalances> {
    const { portfolio } = await this.executeGrpcCall<AccountPortfolioBalancesRequest, AccountPortfolioBalancesResponse>(
      InjectivePortfolioRPC,
      'AccountPortfolioBalances',
      AccountPortfolioBalancesRequest.create({ accountAddress: address }),
    );

    if (!portfolio) {
      return { accountAddress: address, bankBalancesList: [] };
    }

    return {
      accountAddress: portfolio.accountAddress,
      bankBalancesList: portfolio.bankBalances.map(({ denom, amount }) => ({ denom, amount })),
    };
  }
}
