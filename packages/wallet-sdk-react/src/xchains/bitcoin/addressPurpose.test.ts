import { AddressPurpose } from 'sats-connect';
import { expect, it, vi } from 'vitest';
import { toAddressPurpose } from './addressPurpose.js';

it('gives the sats-connect purpose of each address type', () => {
  expect(toAddressPurpose('taproot')).toBe(AddressPurpose.Ordinals);
  expect(toAddressPurpose('segwit')).toBe(AddressPurpose.Payment);
});

it('creates the Xverse and Hana connectors without loading sats-connect', async () => {
  const loaded = vi.fn();
  vi.resetModules();
  vi.doMock('sats-connect', () => {
    loaded();
    return {};
  });
  const { XverseXConnector } = await import('./XverseXConnector.js');
  const { BitcoinHanaXConnector } = await import('./BitcoinHanaXConnector.js');

  expect(new XverseXConnector().addressPurpose).toBe('ordinals');
  expect(new BitcoinHanaXConnector().addressPurpose).toBe('ordinals');
  expect(loaded).not.toHaveBeenCalled();
});
