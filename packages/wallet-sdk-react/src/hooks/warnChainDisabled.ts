import type { ChainType } from '@sodax/types';
import type { SodaxWalletConfig } from '@/types/config.js';

export type ChainEnablementState = {
  enabledChains: ChainType[];
  walletConfig: SodaxWalletConfig | undefined;
};

/**
 * Whether to emit the once-per-chain "not enabled" warning, recording it in `warned`. Silent until `walletConfig` is
 * set: children render before init, and a spurious warning would use up the one shot.
 */
export function shouldWarnChainDisabled(
  chainType: ChainType,
  state: ChainEnablementState,
  warned: Set<ChainType>,
): boolean {
  if (!state.walletConfig) return false;
  if (state.enabledChains.includes(chainType)) return false;
  if (warned.has(chainType)) return false;

  warned.add(chainType);
  return true;
}
