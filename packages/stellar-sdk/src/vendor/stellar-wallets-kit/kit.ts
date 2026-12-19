// SODAX: rewritten; a small class replaces upstream's global-state kit, modal and events.
/**
 * The slice of `StellarWalletsKit` SODAX uses: list the wallets, pick one, read its address, sign.
 * Upstream's modal UI, state store, events and hardware/WalletConnect modules are not part of this copy.
 */
import { AlbedoModule } from "./modules/albedo.module.js";
import { HanaModule } from "./modules/hana.module.js";
import { HotWalletModule } from "./modules/hotwallet.module.js";
import { KleverModule } from "./modules/klever.module.js";
import { LobstrModule } from "./modules/lobstr.module.js";
import { RabetModule } from "./modules/rabet.module.js";
import { VarialModule } from "./modules/varial.module.js";
import { xBullModule } from "./modules/xbull.module.js";
import type { ISupportedWallet, ModuleInterface, Networks } from "./types.js";

/** How long a wallet's availability check may take before it is listed as unavailable. */
const AVAILABILITY_TIMEOUT_MS = 500;

/** The browser wallets SODAX offers, in the order the 1.x kit's `allowAllModules` returned them. */
export function allowAllModules(opts?: { filterBy: (module: ModuleInterface) => boolean }): ModuleInterface[] {
  const modules: ModuleInterface[] = [
    new AlbedoModule(),
    new VarialModule(),
    new RabetModule(),
    new xBullModule(),
    new LobstrModule(),
    new HanaModule(),
    new HotWalletModule(),
    new KleverModule(),
  ];
  return opts?.filterBy ? modules.filter(opts.filterBy) : modules;
}

export interface StellarWalletsKitParams {
  network: Networks;
  modules: ModuleInterface[];
  selectedWalletId?: string;
}

export class StellarWalletsKit {
  private readonly modules: ModuleInterface[];
  private readonly network: Networks;
  private selectedModuleId: string | undefined;

  constructor(params: StellarWalletsKitParams) {
    this.modules = params.modules;
    this.network = params.network;
    if (params.selectedWalletId) this.setWallet(params.selectedWalletId);
  }

  private get selectedModule(): ModuleInterface {
    const target = this.modules.find(mod => mod.productId === this.selectedModuleId);
    if (!target) throw { code: -3, message: "Please set the wallet first" };
    return target;
  }

  /** Every wallet this kit offers, each marked with whether the user has it available right now. */
  async getSupportedWallets(): Promise<ISupportedWallet[]> {
    return Promise.all(
      this.modules.map(async mod => {
        const timer = new Promise<boolean>(resolve => setTimeout(() => resolve(false), AVAILABILITY_TIMEOUT_MS));
        return {
          id: mod.productId,
          name: mod.productName,
          type: mod.moduleType,
          icon: mod.productIcon,
          // SODAX: a module whose check throws is unavailable, instead of failing the whole list.
          isAvailable: await Promise.race([timer, Promise.resolve().then(() => mod.isAvailable()).catch(() => false)]),
          url: mod.productUrl,
        };
      }),
    );
  }

  setWallet(id: string): void {
    const target = this.modules.find(mod => mod.productId === id);
    if (!target) throw new Error(`Wallet id "${id}" is not supported`);
    this.selectedModuleId = target.productId;
  }

  async getAddress(params?: { path?: string; skipRequestAccess?: boolean }): Promise<{ address: string }> {
    const { address } = await this.selectedModule.getAddress(params);
    return { address };
  }

  async signTransaction(
    xdr: string,
    opts?: { networkPassphrase?: string; address?: string; path?: string },
  ): Promise<{ signedTxXdr: string; signerAddress?: string }> {
    return this.selectedModule.signTransaction(xdr, {
      ...opts,
      networkPassphrase: opts?.networkPassphrase || this.network,
    });
  }

  async signMessage(
    message: string,
    opts?: { networkPassphrase?: string; address?: string; path?: string },
  ): Promise<{ signedMessage: string; signerAddress?: string }> {
    return this.selectedModule.signMessage(message, {
      ...opts,
      networkPassphrase: opts?.networkPassphrase || this.network,
    });
  }
}
