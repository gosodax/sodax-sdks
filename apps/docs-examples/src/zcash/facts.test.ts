import {
  ChainKeys,
  getMpcPayoutMinimum,
  isMpcRelayChainKeyType,
  Sodax,
  spokeChainConfig,
  zcashSupportedTokens,
} from '@sodax/sdk';
import { type ZcashWalletLike, ZcashWalletProvider } from '@sodax/wallet-sdk-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The Zcash guide states these in prose; a change here means the pages need one too.
const testKey = '11'.repeat(32);

describe('Zcash guide facts', () => {
  afterEach(() => vi.restoreAllMocks());

  it('settles Zcash through the MPC relay', () => {
    expect(isMpcRelayChainKeyType(ChainKeys.ZCASH_MAINNET)).toBe(true);
  });

  it('ships no Zcash RPC by default', () => {
    expect(spokeChainConfig[ChainKeys.ZCASH_MAINNET].rpcUrl).toBe('');
  });

  it('refuses a deposit without a Zcash RPC before any request is made', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const sodax = new Sodax();
    const walletProvider = new ZcashWalletProvider({ privateKey: testKey });
    const srcAddress = await walletProvider.getWalletAddress();

    await expect(
      sodax.spoke.zcash.deposit({
        srcChainKey: ChainKeys.ZCASH_MAINNET,
        srcAddress,
        to: '0x0000000000000000000000000000000000000001',
        token: zcashSupportedTokens.ZEC.address,
        amount: 1_000_000n,
        data: '0x',
        walletProvider,
      }),
    ).rejects.toThrow('no Zcash RPC configured');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses a deposit when the wallet's active account is not srcAddress, before any ZEC moves", async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const sodax = new Sodax({ chains: { [ChainKeys.ZCASH_MAINNET]: { rpcUrl: 'https://zcash.test.invalid' } } });
    const sendTransfer = vi.fn(async () => 'ab'.repeat(32));
    const walletProvider = new ZcashWalletProvider({
      wallet: {
        getAddress: async () => 't1ActiveAccount',
        sendTransfer,
        signMessage: async () => `0x${'00'.repeat(65)}`,
      },
    });

    await expect(
      sodax.spoke.zcash.deposit({
        srcChainKey: ChainKeys.ZCASH_MAINNET,
        srcAddress: 't1AnotherAccount',
        to: '0x0000000000000000000000000000000000000001',
        token: zcashSupportedTokens.ZEC.address,
        amount: 1_000_000n,
        data: '0x',
        walletProvider,
      }),
    ).rejects.toThrow('wallet account does not match the source address');
    expect(sendTransfer).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('has a payout minimum for ZEC paid out on Zcash', () => {
    const minimum = getMpcPayoutMinimum(zcashSupportedTokens.ZEC);
    expect(minimum).toBeDefined();
    expect(minimum).toBeGreaterThan(0n);
  });

  it('derives a t1 address and signs SDK-built transactions in private-key mode', async () => {
    const walletProvider = new ZcashWalletProvider({ privateKey: testKey });
    expect(await walletProvider.getWalletAddress()).toMatch(/^t1/);
    expect(walletProvider.signTransaction).toBeDefined();
    expect(walletProvider.sendTransfer).toBeUndefined();
  });

  it('lets a browser wallet send the payment itself in wallet mode', async () => {
    const wallet: ZcashWalletLike = {
      getAddress: async () => 't1TestAddress',
      sendTransfer: async () => 'ab'.repeat(32),
      signMessage: async () => `0x${'00'.repeat(65)}`,
    };
    const walletProvider = new ZcashWalletProvider({ wallet });
    expect(await walletProvider.getWalletAddress()).toBe('t1TestAddress');
    expect(walletProvider.sendTransfer).toBeDefined();
    expect(walletProvider.signTransaction).toBeUndefined();
  });
});
