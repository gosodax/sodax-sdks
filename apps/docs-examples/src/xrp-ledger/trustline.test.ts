import { Sodax, xrpSupportedTokens } from '@sodax/sdk';
import { XrpWalletProvider } from '@sodax/wallet-sdk-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureXrpTrustline } from './trustline.js';

const walletProvider = new XrpWalletProvider({ privateKey: '11'.repeat(16) });
const token = xrpSupportedTokens.USDC.address;
const trustSetHash = 'AB'.repeat(32);

const setup = async () => {
  const sodax = new Sodax();
  const address = await walletProvider.getWalletAddress();
  const requestTrustline = vi
    .spyOn(sodax.spoke.xrp, 'requestTrustline')
    .mockResolvedValue({ ok: true, value: trustSetHash });
  return { sodax, address, requestTrustline };
};

describe('ensureXrpTrustline', () => {
  afterEach(() => vi.restoreAllMocks());

  it('signs nothing when the account can already receive, and asks for room for twice the minimum', async () => {
    const { sodax, address, requestTrustline } = await setup();
    const check = vi.spyOn(sodax.spoke.xrp, 'checkDestination').mockResolvedValue({ ready: true });

    await expect(ensureXrpTrustline(sodax, address, token, 5n, walletProvider)).resolves.toBeUndefined();
    expect(check).toHaveBeenCalledWith({ address, token, amount: 5n, maxAmount: 10n });
    expect(requestTrustline).not.toHaveBeenCalled();
  });

  it.each(['no_trustline', 'trustline_limit'] as const)('sets the trustline on %s', async reason => {
    const { sodax, address, requestTrustline } = await setup();
    vi.spyOn(sodax.spoke.xrp, 'checkDestination').mockResolvedValue({ ready: false, reason });
    vi.spyOn(sodax.spoke.xrp, 'canAffordTrustline').mockResolvedValue(true);

    await expect(ensureXrpTrustline(sodax, address, token, 5n, walletProvider)).resolves.toBe(trustSetHash);
    expect(requestTrustline).toHaveBeenCalledWith({ srcAddress: address, token, walletProvider });
  });

  it('signs nothing when a trustline would not help or the account cannot pay for one', async () => {
    const { sodax, address, requestTrustline } = await setup();
    const check = vi.spyOn(sodax.spoke.xrp, 'checkDestination');

    check.mockResolvedValue({ ready: false, reason: 'account_not_found' });
    await expect(ensureXrpTrustline(sodax, address, token, 5n, walletProvider)).rejects.toThrow('account_not_found');

    check.mockResolvedValue({ ready: false, reason: 'no_trustline' });
    vi.spyOn(sodax.spoke.xrp, 'canAffordTrustline').mockResolvedValue(false);
    await expect(ensureXrpTrustline(sodax, address, token, 5n, walletProvider)).rejects.toThrow('spendable XRP');
    expect(requestTrustline).not.toHaveBeenCalled();
  });
});
