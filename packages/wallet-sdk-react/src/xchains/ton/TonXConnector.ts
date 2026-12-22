import type { TonConnectLike } from '@sodax/wallet-sdk-core';
import type { XAccount } from '@/types/index.js';
import { XConnector } from '@/core/index.js';
import { TonXService } from './TonXService.js';

// Self-contained data URI (the TON mark) — avoids cross-origin/CORS image fetches.
const TON_ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='16' fill='%230098ea'/%3E%3Cpath d='M10 10h12l-6 13z' fill='none' stroke='%23fff' stroke-width='1.8' stroke-linejoin='round'/%3E%3Cpath d='M16 10v13' stroke='%23fff' stroke-width='1.8'/%3E%3C/svg%3E";

/**
 * TonConnect connector; its modal lists every TON wallet, so there is nothing to detect. The account address is the
 * wallet's 32-byte public key, which is how the MPC relay and the SDK identify a TON user.
 */
export class TonXConnector extends XConnector {
  constructor() {
    super('TON', 'TonConnect', 'tonconnect');
  }

  async connect(): Promise<XAccount | undefined> {
    const ui = await TonXService.getInstance().tonConnect();
    // A restored session is already connected; wait for the restore so it is not opened twice.
    await ui.connectionRestored;
    if (!ui.account) {
      const connected = await new Promise<boolean>((resolve, reject) => {
        const cleanups: (() => void)[] = [];
        let settled = false;
        const cleanup = () => {
          for (const unsubscribe of cleanups) unsubscribe();
        };
        const finish = (connected: boolean) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(connected);
        };
        const fail = (error: unknown) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(error instanceof Error ? error : new Error(String(error)));
        };
        const subscribe = (unsubscribe: () => void) => {
          if (settled) unsubscribe();
          else cleanups.push(unsubscribe);
        };
        subscribe(
          ui.onStatusChange(wallet => {
            if (wallet) finish(true);
          }, fail),
        );
        subscribe(
          ui.onModalStateChange(state => {
            if (state.status === 'closed' && state.closeReason === 'action-cancelled' && !ui.account) finish(false);
          }),
        );
        if (!settled) ui.openModal().catch(fail);
      });
      if (!connected) return undefined;
    }
    const publicKey = ui.account?.publicKey;
    if (!publicKey) {
      await ui.disconnect().catch(() => {});
      throw new Error(
        'The connected TON wallet did not expose its public key, which SODAX needs to identify the account.',
      );
    }
    return { address: `0x${publicKey.toLowerCase()}`, xChainType: this.xChainType };
  }

  async disconnect(): Promise<void> {
    await TonXService.getInstance().connectedUi?.disconnect();
  }

  public override get icon(): string {
    return TON_ICON;
  }

  public override get isInstalled(): boolean {
    return true;
  }

  /**
   * Synchronous adapter over TonConnect: the registry builds providers before TonConnect exists after a page reload.
   * Creating it starts now, so the session restores.
   */
  public getTonConnect(): TonConnectLike {
    const service = TonXService.getInstance();
    if (typeof window !== 'undefined' && service.manifestUrl) void service.tonConnect();
    return {
      get account() {
        return service.connectedUi?.account ?? null;
      },
      sendTransaction: async tx => (await service.tonConnect()).sendTransaction(tx),
      signData: async payload => (await service.tonConnect()).signData(payload),
    };
  }
}
