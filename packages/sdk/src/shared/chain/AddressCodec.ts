import type { Hex } from '@sodax/types';

/** How one chain family writes its addresses for the hub. Each family's `address.ts` exports one. */
export type AddressCodec = {
  readonly encode: (address: string) => Hex;
  readonly decode: (encoded: Hex) => string;
  /** Set when a hub release pays to other bytes than `encode` gives. */
  readonly encodeRecipient?: (address: string) => Hex;
  /** Set when the family names a token by text that is not an address, such as `0:0`, `inj` or `factory/…`. */
  readonly encodeToken?: (token: string) => Hex;
};
