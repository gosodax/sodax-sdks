import { stringToHex, type Hex } from 'viem';
import { isValidInjectiveAddress } from '../shared/guards.js';
import { hexToUtf8 } from '../shared/utils/address-bytes.js';
import { invariant } from '../shared/utils/tiny-invariant.js';
import type { AddressCodec, Delivery } from './Delivery.js';
import { noRecipientCheck } from './recipient.js';

function encode(address: string): Hex {
  invariant(isValidInjectiveAddress(address), `Invalid Injective address: ${address}`);
  return stringToHex(address);
}

const address = {
  encode,
  decode: hexToUtf8,
  encodeRecipient: encode,
  encodeToken: token => stringToHex(token),
} satisfies AddressCodec;

export const injectiveDelivery = {
  address,
  checkRecipient: noRecipientCheck,
  receiptGrant: null,
  hubRelease: {},
} satisfies Delivery<'INJECTIVE'>;
