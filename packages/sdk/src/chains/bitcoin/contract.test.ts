import { ChainKeys, type BitcoinChainKey } from '@sodax/types';
import { describe, expect, it, vi } from 'vitest';
import { Sodax } from '../../shared/entities/Sodax.js';
import type { SendMessageParams } from '../../shared/types/spoke-types.js';
import { bitcoinContract } from './contract.js';

const service = new Sodax().spoke.bitcoin;
const sendMessage = vi.spyOn(service, 'sendMessage').mockRejectedValue(new Error('stopped before the network'));
const contract = bitcoinContract(service);

const params: SendMessageParams<BitcoinChainKey, true> = {
  srcChainKey: ChainKeys.BITCOIN_MAINNET,
  srcAddress: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
  dstChainKey: ChainKeys.SONIC_MAINNET,
  dstAddress: '0x1111111111111111111111111111111111111111',
  payload: '0x',
  raw: true,
};

describe('bitcoinContract.sendMessage', () => {
  it.each([
    ['no wallet mode', params],
    ['the TRADING wallet mode', { ...params, walletMode: 'TRADING' }],
    ['the USER wallet mode', { ...params, walletMode: 'USER' }],
    ['an undefined wallet mode', { ...params, walletMode: undefined }],
  ])('passes params with %s on unchanged', async (_, given) => {
    await expect(contract.operations.sendMessage(given)).rejects.toThrow('stopped before the network');
    expect(sendMessage).toHaveBeenLastCalledWith(given);
  });

  it.each(['SOMETHING_ELSE', null, 1])(
    'passes the wallet mode %s on as USER, the path it always took',
    async walletMode => {
      const given = { ...params, walletMode };
      await expect(contract.operations.sendMessage(given)).rejects.toThrow('stopped before the network');
      expect(sendMessage).toHaveBeenLastCalledWith({ ...params, walletMode: 'USER' });
    },
  );
});
