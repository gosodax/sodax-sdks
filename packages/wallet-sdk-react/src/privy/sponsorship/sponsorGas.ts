import { type EvmChainKey, getEvmChainKeyByChainId } from '@sodax/types';
import { SODAX_EVM_CHAINS } from '@/xchains/evm/EvmXService.js';
import { PRIVY_SPONSORABLE_CHAIN_KEYS } from '@/privy/constants.js';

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
    const id = SODAX_EVM_CHAINS.find(chain => getEvmChainKeyByChainId(chain.id) === key)?.id;
    if (id === undefined) {
      warn(`privy(): sponsorGas '${String(key)}' has no EVM chain in this SDK and is ignored.`);
      continue;
    }
    ids.add(id);
  }
  return ids;
}
