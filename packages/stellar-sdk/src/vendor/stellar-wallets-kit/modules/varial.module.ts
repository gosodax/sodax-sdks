import {
  getAddress,
  isConnected,
  requestAccess,
  signMessage,
  signTransaction,
} from "@stellar/freighter-api";
// SODAX: `encodeBase64` comes from ../utils.js instead of `@std/encoding`.
import { encodeBase64, parseError } from "../utils.js";
import { type ModuleInterface, ModuleType } from "../types.js";

declare const window:
  & Window
  & typeof globalThis
  & {
    stellar?: {
      provider: string;
      platform: string;
      version: string;
    };
  };

// SODAX: keeps the pre-rename Freighter id so connections stored before the rename still reconnect.
export const VARIAL_ID: string = "freighter";

// SODAX: removed `signAuthEntry` and `getNetwork`, which SODAX never calls.
export class VarialModule implements ModuleInterface {
  moduleType: ModuleType = ModuleType.HOT_WALLET;

  productId: string = VARIAL_ID;
  productName: string = "Varial";
  productUrl: string = "https://varialwallet.com";
  productIcon: string = "https://stellar.creit.tech/wallet-icons/varial.png";

  async runChecks(): Promise<void> {
    if (!(await this.isAvailable())) {
      throw new Error("Varial is not connected");
    }
  }

  async isAvailable(): Promise<boolean> {
    // If these values are set it means we are loading the module from the Varial mobile app and so we need to
    // use WalletConnect instead.
    if (window.stellar?.provider === "freighter" && window.stellar?.platform === "mobile") return false;
    if (window.stellar?.provider === "varial" && window.stellar?.platform === "mobile") return false;

    try {
      const response = await isConnected();
      return !response.error && response.isConnected;
    } catch (e) {
      console.error(e);
      return false;
    }
  }

  async getAddress(params: { skipRequestAccess?: boolean }): Promise<{ address: string }> {
    try {
      await this.runChecks();

      if (params?.skipRequestAccess !== true) {
        const requestAccessResult = await requestAccess();
        if (requestAccessResult.error) return Promise.reject(parseError(requestAccessResult.error));
      }

      const { address, error } = await getAddress();
      if (error) return Promise.reject(error);
      if (!address) {
        return Promise.reject({
          code: -3,
          message: "Getting the address from Varial is not allowed, please request access first.",
        });
      }

      return { address };
    } catch (e) {
      throw parseError(e);
    }
  }

  async signTransaction(
    xdr: string,
    opts?: {
      networkPassphrase?: string;
      address?: string;
      path?: string;
    },
  ): Promise<{ signedTxXdr: string; signerAddress?: string }> {
    try {
      await this.runChecks();

      const { signedTxXdr, signerAddress, error } = await signTransaction(xdr, {
        address: opts?.address,
        networkPassphrase: opts?.networkPassphrase,
      });

      if (error) return Promise.reject(error);

      return { signedTxXdr, signerAddress: signerAddress };
    } catch (e) {
      throw parseError(e);
    }
  }


  async signMessage(
    message: string,
    opts?: {
      networkPassphrase?: string;
      address?: string;
      path?: string;
    },
  ): Promise<{ signedMessage: string; signerAddress?: string }> {
    try {
      await this.runChecks();

      const { signedMessage, signerAddress, error } = await signMessage(message, {
        address: opts?.address,
        networkPassphrase: opts?.networkPassphrase,
      });

      if (error) return Promise.reject(error);
      if (!signedMessage) {
        return Promise.reject({
          code: -3,
          message: "signedMessage returned from Varial is undefined.",
        });
      }

      return {
        signedMessage: typeof signedMessage === "string" ? signedMessage : encodeBase64(new Uint8Array(signedMessage)),
        signerAddress: signerAddress,
      };
    } catch (e) {
      throw parseError(e);
    }
  }

}
