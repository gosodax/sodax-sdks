import { EventEmitter } from 'eventemitter3';
import { GeneralException, WalletException } from '../../exceptions/index.js';
import type { DirectSignResponse } from '../../sdk-ts/core/tx/tx.js';
import type { ChainId } from '../../ts-types/index.js';
import { Wallet, type WalletDeviceType, WalletStrategyEmitterEventType } from '../../wallet-base/enums.js';
import type {
  ConcreteStrategiesArg,
  ConcreteWalletStrategy,
  CosmosTransactionToSign,
  CosmosWalletAbstraction,
  WalletStrategyArguments,
} from '../../wallet-base/types.js';
import { isCosmosWallet, isEvmWallet } from '../../wallet-base/wallet.js';

const isWallet = (key: string): key is Wallet => Object.values<string>(Wallet).includes(key);

const getInitialWallet = (args: WalletStrategyArguments): Wallet => {
  if (args.wallet) {
    return args.wallet;
  }

  const keys = Object.keys(args.strategies || {}).filter(isWallet);
  const [firstKey] = keys;

  if (!firstKey) {
    return Wallet.Metamask;
  }

  if (keys.includes(Wallet.Metamask) && args.evmOptions) {
    return Wallet.Metamask;
  }

  if (keys.includes(Wallet.Keplr) && !args.evmOptions) {
    return Wallet.Keplr;
  }

  return firstKey;
};

/**
 * Routes wallet calls to the strategy of the selected wallet and emits signing/broadcast lifecycle events.
 * Upstream also exposes EVM transaction sending, amino signing, offline signers and hardware-wallet helpers.
 */
export class BaseWalletStrategy {
  public strategies: ConcreteStrategiesArg;
  public wallet: Wallet;
  public args: WalletStrategyArguments;

  private readonly emitter = new EventEmitter<WalletStrategyEmitterEventType>();
  public on = this.emitter.on.bind(this.emitter);
  public off = this.emitter.off.bind(this.emitter);
  public emit = this.emitter.emit.bind(this.emitter);

  constructor(args: WalletStrategyArguments) {
    this.args = args;
    this.strategies = args.strategies;
    this.wallet = getInitialWallet(args);
  }

  public getWallet(): Wallet {
    return this.wallet;
  }

  public async setWallet(wallet: Wallet): Promise<void> {
    this.wallet = wallet;
    await this.getStrategy().initStrategy?.();
  }

  public getStrategy(): ConcreteWalletStrategy {
    const strategy = this.strategies[this.wallet];

    if (!strategy) {
      throw new GeneralException(new Error(`Wallet ${this.wallet} is not enabled/available!`));
    }

    return strategy;
  }

  public getAddresses(): Promise<string[]> {
    return this.getStrategy().getAddresses();
  }

  public getWalletDeviceType(): Promise<WalletDeviceType> {
    return this.getStrategy().getWalletDeviceType();
  }

  public getPubKey(address?: string): Promise<string> {
    return this.getStrategy().getPubKey(address);
  }

  public enable(): Promise<boolean> {
    return this.getStrategy().enable();
  }

  public getEthereumChainId(): Promise<string> {
    return this.getStrategy().getEthereumChainId();
  }

  public async signEip712TypedData(
    eip712TypedData: string,
    address: string,
    options: { txTimeout?: number } = {},
  ): Promise<string> {
    if (isCosmosWallet(this.wallet)) {
      throw new WalletException(new Error(`You can't sign Ethereum Transaction using ${this.wallet}`));
    }

    if (this.wallet === Wallet.Phantom) {
      await this.enable();
    }

    this.emit(WalletStrategyEmitterEventType.TransactionSignStart);
    const response = await this.getStrategy().signEip712TypedData(eip712TypedData, address, options);
    this.emit(WalletStrategyEmitterEventType.TransactionSigned);

    return response;
  }

  public async signCosmosTransaction(transaction: CosmosTransactionToSign): Promise<DirectSignResponse> {
    if (isEvmWallet(this.wallet)) {
      throw new WalletException(new Error(`You can't sign Cosmos Transaction using ${this.wallet}`));
    }

    this.emit(WalletStrategyEmitterEventType.TransactionSignStart);
    const response = await this.getStrategy().signCosmosTransaction(transaction);
    this.emit(WalletStrategyEmitterEventType.TransactionSigned);

    return response;
  }

  public async signArbitrary(signer: string, data: string | Uint8Array): Promise<string> {
    this.emit(WalletStrategyEmitterEventType.TransactionSignStart);
    const response = await this.getStrategy().signArbitrary(signer, data);
    this.emit(WalletStrategyEmitterEventType.TransactionSigned);

    return response;
  }

  public async onAccountChange(callback: (account: string | string[]) => void): Promise<void> {
    await this.getStrategy().onAccountChange?.(callback);
  }

  public async disconnect(): Promise<void> {
    const strategy = this.getStrategy();

    if (strategy.disconnect) {
      await strategy.disconnect();
      this.emit(WalletStrategyEmitterEventType.WalletStrategyDisconnect);
    }
  }

  public getCosmosWallet(chainId: ChainId): CosmosWalletAbstraction {
    const strategy = this.getStrategy();

    if (!strategy.getCosmosWallet) {
      throw new WalletException(new Error(`This method is not available for ${this.getWallet()} wallet`));
    }

    return strategy.getCosmosWallet(chainId);
  }
}
