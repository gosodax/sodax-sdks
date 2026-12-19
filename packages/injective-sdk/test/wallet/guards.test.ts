import { afterEach, describe, expect, it, vi } from 'vitest';
import { Wallet, isCosmosBrowserWallet, isCosmosWalletInstalled, isEvmBrowserWallet } from '../../src/wallet.js';
import { installWindow } from './helpers.js';

describe('wallet type guards', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the upstream wallet ids', () => {
    expect(Wallet.Metamask).toBe('metamask');
    expect(Wallet.Keplr).toBe('keplr');
    expect(Wallet.Leap).toBe('leap');
    expect(Wallet.OkxWallet).toBe('okx-wallet');
    expect(Wallet.TrustWallet).toBe('trust-wallet');
    expect(Object.values(Wallet)).toHaveLength(25);
  });

  it.each([
    Wallet.Metamask,
    Wallet.Rabby,
    Wallet.Phantom,
    Wallet.OkxWallet,
    Wallet.TrustWallet,
    Wallet.BitGet,
    Wallet.Rainbow,
    Wallet.KeplrEvm,
  ])('%s is an EVM browser wallet', wallet => {
    expect(isEvmBrowserWallet(wallet)).toBe(true);
    expect(isCosmosBrowserWallet(wallet)).toBe(false);
  });

  it.each([
    Wallet.Keplr,
    Wallet.Leap,
    Wallet.Ninji,
    Wallet.OWallet,
    Wallet.Cosmostation,
  ])('%s is a Cosmos browser wallet', wallet => {
    expect(isCosmosBrowserWallet(wallet)).toBe(true);
    expect(isEvmBrowserWallet(wallet)).toBe(false);
  });

  it.each([
    Wallet.Ledger,
    Wallet.PrivateKey,
    Wallet.WalletConnect,
    Wallet.Magic,
    Wallet.LedgerCosmos,
  ])('%s is neither', wallet => {
    expect(isEvmBrowserWallet(wallet)).toBe(false);
    expect(isCosmosBrowserWallet(wallet)).toBe(false);
  });

  it('detects installed Cosmos extensions from their window globals', () => {
    expect(isCosmosWalletInstalled(Wallet.Keplr)).toBe(false);

    installWindow({ keplr: {}, cosmostation: { providers: { keplr: {} } } });

    expect(isCosmosWalletInstalled(Wallet.Keplr)).toBe(true);
    expect(isCosmosWalletInstalled(Wallet.Leap)).toBe(false);
    expect(isCosmosWalletInstalled(Wallet.Cosmostation)).toBe(true);
    expect(isCosmosWalletInstalled(Wallet.Metamask)).toBe(false);
  });
});
