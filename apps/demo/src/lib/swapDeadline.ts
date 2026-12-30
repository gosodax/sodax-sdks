import { ChainKeys } from '@sodax/dapp-kit';

/** Seconds until a swap expires. A Bitcoin deposit waits for a block, so the usual 5 minutes would expire first. */
export function swapDeadlineSeconds(srcChainKey: string): number {
  return srcChainKey === ChainKeys.BITCOIN_MPC_MAINNET ? 2 * 60 * 60 : 5 * 60;
}
