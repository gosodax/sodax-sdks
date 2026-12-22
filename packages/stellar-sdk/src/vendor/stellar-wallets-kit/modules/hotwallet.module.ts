import { requestHotWallet } from "../../../hot-wallet.js";
import { type ModuleInterface, ModuleType, } from "../types.js";

export const HOTWALLET_ID: string = "hot-wallet";

// SODAX: replaced `@hot-wallet/sdk`, which installs every chain's SDK, with `hot-wallet.ts` and checks on its answers.
// SODAX: removed `signAuthEntry` and `getNetwork`, which SODAX never calls.
const hasString = <K extends string>(value: unknown, key: K): value is Record<K, string> =>
  typeof value === "object" && value !== null && typeof Reflect.get(value, key) === "string";

async function request<K extends string>(method: string, params: object, key: K): Promise<Record<K, string>> {
  const answer = await requestHotWallet(method, params);
  if (!hasString(answer, key)) throw new Error(`HOT Wallet did not return ${key}`);
  return answer;
}

export class HotWalletModule implements ModuleInterface {
  moduleType: ModuleType = ModuleType.HOT_WALLET;
  productId: string = HOTWALLET_ID;
  productName: string = "HOT Wallet";
  productUrl: string = "https://hot-labs.org/wallet";
  productIcon: string = "https://storage.herewallet.app/logo.png";

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async getAddress(): Promise<{ address: string }> {
    return await request("stellar:getAddress", {}, "address");
  }

  async signTransaction(
    xdr: string,
    opts?: { address?: string },
  ): Promise<{ signedTxXdr: string; signerAddress?: string }> {
    return await request("stellar:signTransaction", { xdr, accountToSign: opts?.address }, "signedTxXdr");
  }

  async signMessage(
    message: string,
    opts?: { address?: string },
  ): Promise<{ signedMessage: string; signerAddress?: string }> {
    return await request("stellar:signMessage", { message, accountToSign: opts?.address }, "signedMessage");
  }
}
