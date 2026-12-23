import { decodeSeed, hexToBytes, Wallet } from '../src/index.js';
import type { XrpLibrary } from './scenarios.js';

export const slimLibrary: XrpLibrary = {
  seedType: seed => decodeSeed(seed).type,
  wallet: seed => {
    const wallet = new Wallet(decodeSeed(seed).entropy);
    return {
      publicKey: wallet.publicKey,
      address: wallet.address,
      sign: messageHex => wallet.sign(hexToBytes(messageHex)),
      signTransaction: tx => wallet.signTransaction(tx),
    };
  },
};
