import { getChainType, type SpokeChainKey } from '@sodax/types';
import { address as bitcoinjsAddress } from 'bitcoinjs-lib';
import { encodeAddress, encodeRecipient } from '../shared/index.js';

const isZero = (hex: string): boolean => /^(0x)?0*$/i.test(hex);

/** Every source chain is a mainnet, so a testnet form would refund to an address nobody can spend from there. */
function isMainnetForm(chainKey: SpokeChainKey, address: string, identity: string): boolean {
  switch (getChainType(chainKey)) {
    case 'BITCOIN':
      try {
        return bitcoinjsAddress.fromBech32(address).prefix === 'bc';
      } catch {
        const { version } = bitcoinjsAddress.fromBase58Check(address);
        return version === 0 || version === 5;
      }
    case 'STACKS': {
      // Serialized principal: type byte, then the c32 version (22 SP / 20 SM on mainnet).
      const version = Number.parseInt(identity.slice(4, 6), 16);
      return version === 22 || version === 20;
    }
    default:
      return true;
  }
}

/** The account bytes of an encoded address, without the type or version header some chains prefix. */
function accountBytes(chainKey: SpokeChainKey, identity: string): string {
  switch (getChainType(chainKey)) {
    case 'STELLAR':
      return identity.slice(-64);
    case 'STACKS':
      return identity.slice(6, 46);
    case 'ICON':
      return identity.slice(4);
    default:
      return identity;
  }
}

/**
 * Whether a refund to `address` on `chainKey` can land and be spent: it encodes as a source-chain recipient, is a
 * mainnet form, and neither its recipient word nor its account bytes are all zero (the zero key or burn address).
 */
export function isValidRefundAddress(chainKey: SpokeChainKey, address: string): boolean {
  try {
    const identity = encodeAddress(chainKey, address);
    return (
      !isZero(encodeRecipient(chainKey, address)) &&
      !isZero(accountBytes(chainKey, identity)) &&
      isMainnetForm(chainKey, address, identity)
    );
  } catch {
    return false;
  }
}
