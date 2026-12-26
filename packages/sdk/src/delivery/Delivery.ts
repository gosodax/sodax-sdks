import type { ChainType, GetChainType, Hex, MpcRelayChainKey, SpokeChainKey } from '@sodax/types';
import type { ConfigService } from '../shared/config/ConfigService.js';

/** How one chain type writes its addresses for the hub. */
export type AddressCodec = {
  readonly encode: (address: string) => Hex;
  readonly decode: (encoded: Hex) => string;
  /** The bytes a hub release pays to on `chainKey`, which are not always the bytes `encode` gives. */
  readonly encodeRecipient: (address: string, chainKey: SpokeChainKey) => Hex;
  /** A token is named by its address, or by text that is no address, such as `0:0`, `inj` or `factory/…`. */
  readonly encodeToken: (token: string) => Hex;
};

/** Whether a release recipient can receive; a refusal names a `<chain>-<reason>` code and a message for whoever picked it. */
export type ReleaseRecipientReadiness = { ready: true } | { ready: false; reason: string; message: string };

export type RecipientCheck = (params: {
  config: ConfigService;
  chainKey: SpokeChainKey;
  /** As the hub holds it: the bytes `encodeRecipient` gives. */
  recipient: Hex;
  token: string;
  /** In the spoke token's decimals. */
  amount: bigint;
  /** The most a solver fill can deliver; `amount` when left out. */
  maxAmount?: bigint;
}) => Promise<ReleaseRecipientReadiness>;

/** Whether `owner` holds the grant its chain asks of an account before it can receive `amount` of `token`. */
export type ReceiptGrantRead = (params: {
  config: ConfigService;
  owner: string;
  token: string;
  /** In the spoke token's decimals. */
  amount: bigint;
}) => Promise<boolean>;

/** How long the MPC relay is given to pay a release on one chain, and how often it is told again meanwhile. */
export type HubReleaseTiming = { readonly settlementFloorMs: number; readonly renotifyIntervalMs: number };

type MpcRelayChainKeyOf<T extends ChainType> = {
  [K in MpcRelayChainKey]: GetChainType<K> extends T ? K : never;
}[MpcRelayChainKey];

/**
 * What SODAX needs to deliver to a chain of type `T`, with none of the chain type's own code or library: the bytes of
 * an address, whether a recipient can receive, the grant a recipient needs, and the timing of a release through the MPC relay.
 */
export type Delivery<T extends ChainType> = {
  readonly address: AddressCodec;
  readonly checkRecipient: RecipientCheck;
  /** The read behind an approval that gates receipt, asked for a recipient. `null` where approval gates none. */
  readonly receiptGrant: ReceiptGrantRead | null;
  /** Written with the chain keys as literal names: a key read from `ChainKeys` would make the statement a side effect. */
  readonly hubRelease: { readonly [K in MpcRelayChainKeyOf<T>]: HubReleaseTiming };
};
