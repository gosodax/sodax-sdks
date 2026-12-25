import type { Hex, SpokeChainKey } from '@sodax/types';
import type { RecipientCheck, ReleaseRecipientReadiness } from './Delivery.js';

export const READY: ReleaseRecipientReadiness = { ready: true };

export const refusal = (reason: string, message: string): ReleaseRecipientReadiness => ({
  ready: false,
  reason,
  message,
});

/** For a chain type whose recipients need nothing set up before they can receive. */
export const noRecipientCheck: RecipientCheck = async () => READY;

/** The 20-byte identity of an MPC relay chain as the left-padded word a hub release pays to. */
export function identityWord(identity: Hex, chainKey: SpokeChainKey): Hex {
  const hash = identity.replace(/^0x/, '');
  if (!/^[0-9a-fA-F]{40}$/.test(hash)) {
    throw new Error(`[encodeRecipient] expected a 20-byte identity for ${chainKey}, got ${hash.length / 2} bytes`);
  }
  return `0x${'00'.repeat(12)}${hash}`;
}
