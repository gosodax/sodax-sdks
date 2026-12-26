import { ChainKeys } from '@sodax/types';
import { stringToHex, type Hex } from 'viem';
import { isValidNearAccountId } from '../shared/guards.js';
import { hexToUtf8 } from '../shared/utils/address-bytes.js';
import { invariant } from '../shared/utils/tiny-invariant.js';
import type { AddressCodec, Delivery, RecipientCheck } from './Delivery.js';
import { isNearStorageRegistered } from './near-storage.js';
import { READY, refusal } from './recipient.js';

function encode(address: string): Hex {
  invariant(isValidNearAccountId(address), `Invalid NEAR account id: ${address}`);
  return stringToHex(address);
}

const address = {
  encode,
  decode: hexToUtf8,
  encodeRecipient: encode,
  encodeToken: token => stringToHex(token),
} satisfies AddressCodec;

const checkRecipient: RecipientCheck = async ({ config, recipient, token }) => {
  const accountId = hexToUtf8(recipient);
  const { rpcUrl } = config.getChainConfig(ChainKeys.NEAR_MAINNET);
  return (await isNearStorageRegistered(rpcUrl, token, accountId))
    ? READY
    : refusal(
        'near-storage_unregistered',
        `NEAR destination ${accountId} cannot hold ${token}: the account does not exist or has no storage registration for it — create the account if needed, then register storage (sodax.spoke.near.registerStorage)`,
      );
};

export const nearDelivery = { address, checkRecipient, receiptGrant: null, hubRelease: {} } satisfies Delivery<'NEAR'>;
