import { type ModuleInterface, ModuleType } from "../types.js";
import { parseError } from "../utils.js";

declare const window: Window & {
  kleverWallet?: {
    stellar?: any;
  };
};

export const KLEVER_ID = "klever";

// SODAX: removed `signAuthEntry` and `getNetwork`, which SODAX never calls.
export class KleverModule implements ModuleInterface {
  moduleType: ModuleType = ModuleType.HOT_WALLET;

  productId: string = KLEVER_ID;
  productName: string = "Klever Wallet";
  productUrl: string = "https://klever.io/";
  productIcon: string = "https://stellar.creit.tech/wallet-icons/klever.png";

  async runChecks(): Promise<void> {
    if (!(await this.isAvailable())) {
      throw new Error("Klever Wallet is not installed");
    }
  }

  async isAvailable(): Promise<boolean> {
    return typeof window !== "undefined" && !!window.kleverWallet?.stellar;
  }

  async getAddress(): Promise<{ address: string }> {
    return this.runChecks()
      .then(() => window.kleverWallet!.stellar!.getAddress())
      .catch((e) => {
        throw parseError(e);
      });
  }

  async signTransaction(
    xdr: string,
    opts?: {
      networkPassphrase?: string;
      address?: string;
      path?: string;
    },
  ): Promise<{ signedTxXdr: string; signerAddress?: string }> {
    return this.runChecks()
      .then(() => window.kleverWallet!.stellar!.signTransaction(xdr, opts))
      .catch((e) => {
        throw parseError(e);
      });
  }


  async signMessage(
    message: string,
    opts?: {
      address?: string;
    },
  ): Promise<{ signedMessage: string; signerAddress?: string }> {
    return this.runChecks()
      .then(() => window.kleverWallet!.stellar!.signMessage(message, opts))
      .catch((e) => {
        throw parseError(e);
      });
  }

}
