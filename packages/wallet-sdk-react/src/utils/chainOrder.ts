import type { ChainType } from '@sodax/types';

/** Unlisted chains go last, alphabetically. Shared so `useChainGroups` and `useConnectedChains` order identically. */
export function compareChainByOrder(a: ChainType, b: ChainType, order: readonly ChainType[]): number {
  const ia = order.indexOf(a);
  const ib = order.indexOf(b);
  if (ia === -1 && ib === -1) return a.localeCompare(b);
  if (ia === -1) return 1;
  if (ib === -1) return -1;
  return ia - ib;
}
