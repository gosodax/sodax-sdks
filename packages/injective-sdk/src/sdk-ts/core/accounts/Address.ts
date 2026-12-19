import { bech32 } from '@scure/base';
import { BECH32_ADDR_ACC_PREFIX } from '../../utils/address.js';
import { hexToUint8Array, uint8ArrayToHex } from '../../utils/encoding.js';

export class Address {
  public bech32Address: string;

  constructor(bech32Address: string) {
    this.bech32Address = bech32Address;
  }

  get address(): string {
    return this.bech32Address;
  }

  static fromHex(hex: string, prefix: string = BECH32_ADDR_ACC_PREFIX): Address {
    return new Address(bech32.encode(prefix, bech32.toWords(hexToUint8Array(hex))));
  }

  toBech32(prefix: string = BECH32_ADDR_ACC_PREFIX): string {
    return bech32.encode(prefix, bech32.toWords(hexToUint8Array(this.toHex())));
  }

  toHex(): string {
    const bytes = bech32.fromWords(bech32.decode(this.bech32Address as `${string}1${string}`).words);
    return `0x${uint8ArrayToHex(bytes)}`;
  }
}
