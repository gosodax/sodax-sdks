import { GeneralException } from '../exceptions/index.js';
import { BaseWalletStrategy } from '../wallet-core/strategy/BaseWalletStrategy.js';
import { CosmosWalletStrategy } from '../wallet-cosmos/strategy.js';
import { EvmWalletStrategy } from '../wallet-evm/strategy.js';
import { Wallet } from '../wallet-base/enums.js';
import type { ConcreteWalletStrategy, WalletStrategyArguments } from '../wallet-base/types.js';
import { isEvmWallet } from '../wallet-base/wallet.js';

const createStrategy = (args: WalletStrategyArguments, wallet: Wallet): ConcreteWalletStrategy | undefined => {
  const { evmOptions } = args;

  if (isEvmWallet(wallet) && !evmOptions?.evmChainId) {
    return undefined;
  }

  switch (wallet) {
    case Wallet.Metamask:
    case Wallet.TrustWallet:
    case Wallet.Phantom:
    case Wallet.OkxWallet:
    case Wallet.BitGet:
    case Wallet.Rainbow:
    case Wallet.Rabby:
    case Wallet.KeplrEvm:
      return evmOptions ? new EvmWalletStrategy({ chainId: args.chainId, evmOptions, wallet }) : undefined;
    case Wallet.Keplr:
    case Wallet.Leap:
      return new CosmosWalletStrategy({ chainId: args.chainId, wallet });
    default:
      return undefined;
  }
};

/**
 * Wallet strategy that creates the selected wallet's strategy on first use: EVM browser wallets go through the
 * EIP-1193 strategy, Keplr and Leap through the Cosmos strategy. Other upstream wallets are not available.
 */
export class WalletStrategy extends BaseWalletStrategy {
  constructor(args: WalletStrategyArguments) {
    super({ ...args, strategies: {} });
  }

  public override async setWallet(wallet: Wallet): Promise<void> {
    this.wallet = wallet;
    await this.loadStrategy(wallet)?.initStrategy?.();
  }

  /** @throws {GeneralException} if the wallet's strategy was not loaded with {@link setWallet} or {@link loadStrategy}. */
  public override getStrategy(): ConcreteWalletStrategy {
    const strategy = this.strategies[this.wallet];

    if (!strategy) {
      throw new GeneralException(
        new Error(`Wallet ${this.wallet} strategy not loaded. Call setWallet() or loadStrategy() first.`),
      );
    }

    return strategy;
  }

  public loadStrategy(wallet: Wallet = this.wallet): ConcreteWalletStrategy | undefined {
    const existing = this.strategies[wallet];

    if (existing) {
      return existing;
    }

    const strategy = createStrategy(this.args, wallet);

    if (strategy) {
      this.strategies[wallet] = strategy;
    }

    return strategy;
  }
}
