import { getAddress } from 'viem';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChainId } from '../../src/ts-types/index.js';
import { CosmosWalletStrategy } from '../../src/wallet-cosmos/strategy.js';
import { EvmWalletStrategy } from '../../src/wallet-evm/strategy.js';
import { Wallet, WalletStrategy } from '../../src/wallet.js';
import { createCosmosWallet, createEvmProvider, installWindow } from './helpers.js';

const EVM_ADDRESS = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266';

const createWalletStrategy = () =>
  new WalletStrategy({
    chainId: ChainId.Mainnet,
    strategies: {},
    evmOptions: { evmChainId: 1, rpcUrl: 'https://eth.example' },
  });

const createMetamask = () =>
  createEvmProvider({ isMetaMask: true }, method => {
    switch (method) {
      case 'eth_requestAccounts':
        return [EVM_ADDRESS];
      case 'eth_chainId':
        return '0x1';
      case 'personal_sign':
        return '0xsignature';
      default:
        throw new Error(`unexpected ${method}`);
    }
  });

describe('WalletStrategy', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('throws before a wallet strategy is loaded', () => {
    const walletStrategy = createWalletStrategy();

    expect(walletStrategy.getWallet()).toBe(Wallet.Metamask);
    expect(() => walletStrategy.getStrategy()).toThrow('strategy not loaded');
  });

  it('routes MetaMask to the EVM strategy through its EIP-6963 provider', async () => {
    const metamask = createMetamask();
    installWindow({}, [{ rdns: 'io.metamask', name: 'MetaMask', provider: metamask }]);
    const walletStrategy = createWalletStrategy();

    await walletStrategy.setWallet(Wallet.Metamask);
    const strategy = walletStrategy.getStrategy();

    expect(strategy).toBeInstanceOf(EvmWalletStrategy);
    expect(await walletStrategy.getAddresses()).toEqual([EVM_ADDRESS]);
    expect(await walletStrategy.getEthereumChainId()).toBe('0x1');
    expect(await walletStrategy.signArbitrary(EVM_ADDRESS, 'hello')).toBe('0xsignature');
    expect(metamask.request).toHaveBeenCalledWith({
      method: 'personal_sign',
      params: ['0x68656c6c6f', getAddress(EVM_ADDRESS)],
    });
    await expect(walletStrategy.getPubKey()).rejects.toThrow('only fetch PubKey from Cosmos');

    const onChainIdChanged = vi.fn();
    expect(strategy).toHaveProperty('onChainIdChanged');
    if (strategy instanceof EvmWalletStrategy) {
      await strategy.onChainIdChanged(onChainIdChanged);
    }
    expect(metamask.listeners.has('chainChanged')).toBe(true);

    await walletStrategy.disconnect();
    expect(metamask.listeners.has('chainChanged')).toBe(false);
  });

  it('falls back to the legacy global provider of other EVM wallets', async () => {
    const rabby = createEvmProvider({ isRabby: true, isMetaMask: true }, () => [EVM_ADDRESS]);
    installWindow({ rabby });
    const walletStrategy = createWalletStrategy();

    await walletStrategy.setWallet(Wallet.Rabby);

    expect(walletStrategy.getStrategy()).toBeInstanceOf(EvmWalletStrategy);
    expect(await walletStrategy.getAddresses()).toEqual([EVM_ADDRESS]);
  });

  it.each([Wallet.Keplr, Wallet.Leap])('routes %s to the Cosmos strategy', async wallet => {
    const cosmosWallet = createCosmosWallet();
    installWindow({ [wallet]: cosmosWallet });
    const walletStrategy = createWalletStrategy();

    await walletStrategy.setWallet(wallet);

    expect(walletStrategy.getStrategy()).toBeInstanceOf(CosmosWalletStrategy);
    expect(await walletStrategy.getAddresses()).toEqual([cosmosWallet.address]);
    expect(await walletStrategy.getPubKey()).toBe(cosmosWallet.pubKey);
    expect(cosmosWallet.enable).toHaveBeenCalledWith(ChainId.Mainnet);
    await expect(walletStrategy.getEthereumChainId()).rejects.toThrow('not supported');
  });

  it('signs arbitrary data with Keplr but not with Leap, as upstream', async () => {
    const keplr = createCosmosWallet();
    installWindow({ keplr, leap: createCosmosWallet() });
    const walletStrategy = createWalletStrategy();

    await walletStrategy.setWallet(Wallet.Keplr);
    expect(await walletStrategy.signArbitrary(keplr.address, 'hi')).toBe(`signed:${keplr.address}:hi`);
    expect(keplr.signArbitrary).toHaveBeenCalledWith(ChainId.Mainnet, keplr.address, 'hi');

    await walletStrategy.setWallet(Wallet.Leap);
    await expect(walletStrategy.signArbitrary(keplr.address, 'hi')).rejects.toThrow('not supported on leap');
  });

  it('reports a missing Cosmos extension when used', async () => {
    installWindow({});
    const walletStrategy = createWalletStrategy();

    await walletStrategy.setWallet(Wallet.Keplr);

    await expect(walletStrategy.getPubKey()).rejects.toThrow('Please install keplr extension');
  });

  it('does not create EVM strategies without evmOptions, nor strategies for dropped wallets', async () => {
    const walletStrategy = new WalletStrategy({ chainId: ChainId.Mainnet, strategies: {} });

    await walletStrategy.setWallet(Wallet.Metamask);
    expect(() => walletStrategy.getStrategy()).toThrow('strategy not loaded');

    await walletStrategy.setWallet(Wallet.Ledger);
    expect(() => walletStrategy.getStrategy()).toThrow('strategy not loaded');
  });
});
