import { bech32 } from '@scure/base';
import { hexToUint8Array, uint8ArrayToHex } from './encoding.js';

export const BECH32_ADDR_ACC_PREFIX = 'inj';

const getInjectiveAddressBytes = (injectiveAddress: string): Uint8Array =>
  bech32.fromWords(bech32.decode(injectiveAddress as `${string}1${string}`).words);

/** Converts a 0x Ethereum address to its `inj1…` bech32 form. */
export const getInjectiveAddress = (ethAddress: string): string => {
  const addressBytes = hexToUint8Array(ethAddress);

  if (addressBytes.length !== 20) {
    throw new Error(`Invalid Ethereum address: ${ethAddress}`);
  }

  return bech32.encode(BECH32_ADDR_ACC_PREFIX, bech32.toWords(addressBytes));
};

/** Converts an `inj1…` bech32 address to its 0x Ethereum form; a 0x input is returned as is. */
export const getEthereumAddress = (injectiveAddress: string): string => {
  if (injectiveAddress.startsWith('0x')) {
    return injectiveAddress;
  }

  return `0x${uint8ArrayToHex(getInjectiveAddressBytes(injectiveAddress))}`;
};

export const getInjectiveSignerAddress = (address: string | undefined): string => {
  if (!address) {
    return '';
  }

  if (address.startsWith('inj')) {
    return address;
  }

  if (address.startsWith('0x')) {
    return getInjectiveAddress(address);
  }

  return address;
};

export const getEthereumSignerAddress = (address: string | undefined): string => {
  if (!address) {
    return '';
  }

  if (address.startsWith('0x')) {
    return address;
  }

  if (address.startsWith('inj')) {
    return getEthereumAddress(address);
  }

  return `0x${address}`;
};
