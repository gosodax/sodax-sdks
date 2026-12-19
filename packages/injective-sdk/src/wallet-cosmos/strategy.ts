import { WalletException } from '../exceptions/index.js';
import { SignDoc } from '../proto/core/cosmos/tx/v1beta1/tx_pb.js';
import type { DirectSignResponse } from '../sdk-ts/core/tx/tx.js';
import { uint8ArrayToBase64 } from '../sdk-ts/utils/encoding.js';
import type { ChainId } from '../ts-types/index.js';
import { Wallet, WalletDeviceType } from '../wallet-base/enums.js';
import type { ConcreteWalletStrategy, CosmosTransactionToSign } from '../wallet-base/types.js';
import { CosmosWallet } from './wallet.js';

const supportedWallets: readonly Wallet[] = [Wallet.Keplr, Wallet.Leap];

const keystoreChangeEvents: Partial<Record<Wallet, string>> = {
  [Wallet.Keplr]: 'keplr_keystorechange',
  [Wallet.Leap]: 'leap_keystorechange',
};

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Strategy for Keplr and Leap: accounts, public key and DIRECT signing through the extension's offline signer.
 * Upstream also supports Ninji, OWallet and Cosmostation, amino signing and broadcasting through the wallet.
 */
export class CosmosWalletStrategy implements ConcreteWalletStrategy {
  public wallet: Wallet;
  public chainId: ChainId;
  private readonly cosmosWallet: CosmosWallet;
  private accountChangeListener?: () => void;

  constructor(args: { chainId: ChainId; wallet: Wallet }) {
    if (!supportedWallets.includes(args.wallet)) {
      throw new WalletException(new Error(`Cosmos Wallet for ${args.wallet} is not supported.`));
    }

    this.wallet = args.wallet;
    this.chainId = args.chainId;
    this.cosmosWallet = new CosmosWallet({ wallet: args.wallet, chainId: args.chainId });
  }

  async getWalletDeviceType(): Promise<WalletDeviceType> {
    const key = await this.cosmosWallet.getKey();

    return key.isNanoLedger ? WalletDeviceType.Hardware : WalletDeviceType.Browser;
  }

  async enable(): Promise<boolean> {
    return this.cosmosWallet.checkChainIdSupport();
  }

  async disconnect(): Promise<void> {
    const eventName = keystoreChangeEvents[this.wallet];

    if (this.accountChangeListener && eventName && typeof window !== 'undefined') {
      window.removeEventListener(eventName, this.accountChangeListener);
    }

    this.accountChangeListener = undefined;
  }

  async getAddresses(): Promise<string[]> {
    try {
      const accounts = await this.cosmosWallet.getAccounts();
      return accounts.map(account => account.address);
    } catch (e) {
      throw new WalletException(new Error(errorMessage(e)), { context: 'get-accounts' });
    }
  }

  async signCosmosTransaction(transaction: CosmosTransactionToSign): Promise<DirectSignResponse> {
    const signDoc = SignDoc.create({
      bodyBytes: transaction.txRaw.bodyBytes,
      authInfoBytes: transaction.txRaw.authInfoBytes,
      accountNumber: BigInt(transaction.accountNumber),
      chainId: transaction.chainId,
    });

    try {
      return await this.cosmosWallet.signDirect(transaction.address, signDoc);
    } catch (e) {
      throw new WalletException(new Error(errorMessage(e)), { context: 'send-transaction' });
    }
  }

  async signEip712TypedData(): Promise<string> {
    throw new WalletException(new Error('This wallet does not support signing Evm transactions'), {
      context: 'send-transaction',
    });
  }

  async signArbitrary(signer: string, data: string | Uint8Array): Promise<string> {
    try {
      return await this.cosmosWallet.signArbitrary({ data, signer });
    } catch (e) {
      throw new WalletException(new Error(errorMessage(e)), { context: 'sign-arbitrary' });
    }
  }

  async getEthereumChainId(): Promise<string> {
    throw new WalletException(new Error(`getEthereumChainId is not supported on ${this.wallet}`), {
      context: 'get-chain-id',
    });
  }

  async getPubKey(): Promise<string> {
    const key = await this.cosmosWallet.getKey();

    return uint8ArrayToBase64(key.pubKey);
  }

  async onAccountChange(callback: (account: string | string[]) => void): Promise<void> {
    const eventName = keystoreChangeEvents[this.wallet];
    const listener = async () => {
      const [account] = await this.getAddresses();

      if (account !== undefined) {
        callback(account);
      }
    };

    this.accountChangeListener = listener;

    if (eventName && typeof window !== 'undefined') {
      window.addEventListener(eventName, listener);
    }
  }

  public getCosmosWallet(): CosmosWallet {
    return this.cosmosWallet;
  }
}
