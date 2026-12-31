import type { EvmChainKey } from '@sodax/types';
import { PRIVY_SPONSORABLE_CHAIN_KEYS } from '@/privy/constants.js';
import { getWagmiChainId } from '@/utils/index.js';

export type SponsorGas = true | readonly EvmChainKey[];

/** EVM chain ids to sponsor. Drops keys that are not sponsorable, with one warning each. Never throws. */
export function resolveSponsoredChainIds(
  sponsorGas: SponsorGas | undefined,
  warn: (message: string) => void,
): ReadonlySet<number> {
  const keys: readonly EvmChainKey[] =
    sponsorGas === true ? PRIVY_SPONSORABLE_CHAIN_KEYS : Array.isArray(sponsorGas) ? sponsorGas : [];
  const ids = new Set<number>();
  for (const key of keys) {
    if (!PRIVY_SPONSORABLE_CHAIN_KEYS.includes(key)) {
      warn(`privy(): sponsorGas '${String(key)}' is not a sponsorable chain and is ignored.`);
      continue;
    }
    ids.add(getWagmiChainId(key));
  }
  return ids;
}
