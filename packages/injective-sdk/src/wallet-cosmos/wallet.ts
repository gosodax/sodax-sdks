import { WalletException } from '../exceptions/index.js';
import type { SignDoc } from '../proto/core/cosmos/tx/v1beta1/tx_pb.js';
import type { DirectSignResponse } from '../sdk-ts/core/tx/tx.js';
import { Wallet } from '../wallet-base/enums.js';
import type { CosmosWalletAbstraction } from '../wallet-base/types.js';

interface CosmosWalletKey {
  name: string;
  algo: string;
  isNanoLedger: boolean;
  pubKey: Uint8Array;
  address: Uint8Array;
  bech32Address: string;
}

/** The part of the Keplr-compatible `window.keplr` / `window.leap` API this package calls. */
interface CosmosBrowserWallet {
  enable(chainId: string): Promise<void>;
  getKey(chainId: string): Promise<CosmosWalletKey>;
  getOfflineSigner(chainId: string): {
    getAccounts(): Promise<readonly { address: string }[]>;
    signDirect?(signerAddress: string, signDoc: SignDoc): Promise<DirectSignResponse>;
  };
  signArbitrary?(chainId: string, signer: string, data: string | Uint8Array): Promise<{ signature: string }>;
  defaultOptions?: { sign?: Record<string, unknown> };
}

const cosmosWalletGlobals: Partial<Record<Wallet, string>> = {
  [Wallet.Keplr]: 'keplr',
  [Wallet.Leap]: 'leap',
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isCosmosBrowserWallet = (value: unknown): value is CosmosBrowserWallet =>
  isRecord(value) &&
  typeof value.enable === 'function' &&
  typeof value.getKey === 'function' &&
  typeof value.getOfflineSigner === 'function';

/** The wallet's injected object, if the extension is installed (Keplr and Leap only). */
const getCosmosBrowserWallet = (wallet: Wallet): unknown => {
  const name = cosmosWalletGlobals[wallet];
  return name && typeof window !== 'undefined' ? Reflect.get(window, name) : undefined;
};

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Thin wrapper over a Keplr-compatible extension for one chain. Upstream also covers Ninji, OWallet, Cosmostation. */
export class CosmosWallet implements CosmosWalletAbstraction {
  public wallet: Wallet;
  private readonly chainId: string;

  constructor({ wallet, chainId }: { wallet: Wallet; chainId: string }) {
    this.wallet = wallet;
    this.chainId = chainId;
  }

  public async getCosmosWallet(): Promise<CosmosBrowserWallet> {
    const cosmos = this.getCosmos();

    try {
      await cosmos.enable(this.chainId);
      return cosmos;
    } catch (e) {
      throw new WalletException(new Error(errorMessage(e)));
    }
  }

  public async getAccounts(): Promise<readonly { address: string }[]> {
    try {
      return await this.getCosmos().getOfflineSigner(this.chainId).getAccounts();
    } catch (e) {
      throw new WalletException(new Error(errorMessage(e)), { contextModule: 'get-accounts' });
    }
  }

  public async getKey(): Promise<CosmosWalletKey> {
    const cosmosWallet = await this.getCosmosWallet();

    try {
      return await cosmosWallet.getKey(this.chainId);
    } catch (e) {
      throw new WalletException(new Error(errorMessage(e)), { contextModule: this.wallet });
    }
  }

  public async signDirect(signerAddress: string, signDoc: SignDoc): Promise<DirectSignResponse> {
    const signer = this.getCosmos().getOfflineSigner(this.chainId);

    if (!signer.signDirect) {
      throw new WalletException(new Error('signDirect not available'), { context: 'send-transaction' });
    }

    return signer.signDirect(signerAddress, signDoc);
  }

  public async signArbitrary({ data, signer }: { signer: string; data: string | Uint8Array }): Promise<string> {
    const cosmosWallet = await this.getCosmosWallet();

    if (this.wallet !== Wallet.Keplr || !cosmosWallet.signArbitrary) {
      throw new WalletException(new Error(`signArbitrary is not supported on ${this.wallet}`));
    }

    try {
      return (await cosmosWallet.signArbitrary(this.chainId, signer, data)).signature;
    } catch (e) {
      throw new WalletException(new Error(errorMessage(e)), { context: this.wallet, contextModule: 'sign-arbitrary' });
    }
  }

  public async checkChainIdSupport(): Promise<boolean> {
    const [chainName] = this.chainId.split('-');

    try {
      return !!(await this.getCosmos().getKey(this.chainId));
    } catch {
      throw new WalletException(
        new Error(
          `${this.wallet} doesn't support ${chainName || this.chainId} network. Please use another Cosmos wallet`,
        ),
      );
    }
  }

  /** Keplr checks the signer's balance for the fee; with fee delegation the fee payer pays, so the check is lifted. */
  public async disableGasCheck(): Promise<void> {
    await this.setBalanceCheck(true);
  }

  public async enableGasCheck(): Promise<void> {
    await this.setBalanceCheck(false);
  }

  private async setBalanceCheck(disableBalanceCheck: boolean): Promise<void> {
    if (this.wallet !== Wallet.Keplr) {
      return;
    }

    const cosmosWallet = await this.getCosmosWallet();
    cosmosWallet.defaultOptions = {
      ...cosmosWallet.defaultOptions,
      sign: { ...cosmosWallet.defaultOptions?.sign, disableBalanceCheck },
    };
  }

  private getCosmos(): CosmosBrowserWallet {
    const cosmos = getCosmosBrowserWallet(this.wallet);

    if (!isCosmosBrowserWallet(cosmos)) {
      throw new WalletException(new Error(`Please install ${this.wallet} extension`), { contextModule: this.wallet });
    }

    return cosmos;
  }
}
