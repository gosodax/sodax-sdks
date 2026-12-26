import type { ChainType, GetChainType, HubChainKey, SpokeChainKey } from '@sodax/types';
import type { ConfigService } from '../config/ConfigService.js';
import type { SpokeService } from '../services/spoke/SpokeService.js';
import type { ChainContracts } from './ChainContract.js';

/** A chain type as it is written on `sodax.spoke`, in its folder's name and as a key of `chains`. */
export type ChainTypeName = Lowercase<ChainType>;

/** The chain keys a chain type serves. The hub's is served by core. */
export type ChainKeysOf<T extends ChainTypeName> = {
  [K in Exclude<SpokeChainKey, HubChainKey>]: GetChainType<K> extends Uppercase<T> ? K : never;
}[Exclude<SpokeChainKey, HubChainKey>];

/** The services a chain type puts on `sodax.spoke`, under the names they have there. */
export type ChainServicesOf<T extends ChainTypeName> = Pick<
  SpokeService,
  T extends 'evm' ? 'evm' | 'hedera' | 'monad' : T
>;

export type ChainServices = ChainServicesOf<ChainTypeName>;

/** Everything `Sodax` needs from one chain type: its services, and the contract of each chain key it serves. */
export type ChainEntry<T extends ChainTypeName> = {
  /** Found in a bundle exactly when the chain type's code is in it. */
  readonly marker: string;
  readonly connect: (config: ConfigService) => {
    readonly services: ChainServicesOf<T>;
    readonly contracts: ChainContracts<ChainKeysOf<T>>;
  };
};

/** One entry per chain type, each under its own name. */
export type ChainEntries = { readonly [T in ChainTypeName]: ChainEntry<T> };
