import { getAddress, hexToNumber, isHex, toHex } from 'viem';
import { WalletException } from '../exceptions/index.js';
import type { DirectSignResponse } from '../sdk-ts/core/tx/tx.js';
import type { ChainId } from '../ts-types/index.js';
import { Wallet, WalletDeviceType } from '../wallet-base/enums.js';
import type { BrowserEip1193Provider, ConcreteWalletStrategy, WalletStrategyEvmOptions } from '../wallet-base/types.js';
import { isEvmBrowserWallet } from '../wallet-base/wallet.js';
import { getEvmProviderWithFallback, listenForEip6963Providers, requestEip6963Providers } from './providerResolver.js';

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/**
 * Phantom rejects eth_signTypedData_v4 when domain.chainId is a hex string, which the Web3Gateway produces.
 * A numeric chainId gives the same EIP-712 digest; numbers that are not safe integers would be rounded, so refuse them.
 */
const withNumericDomainChainId = (eip712json: string): string => {
  let hasUnsafeNumber = false;
  const typedData: unknown = JSON.parse(eip712json, (_key, value: unknown) => {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) {
      hasUnsafeNumber = true;
    }
    return value;
  });
  const domain = isRecord(typedData) && isRecord(typedData.domain) ? typedData.domain : undefined;
  const chainId = domain?.chainId;

  if (!isRecord(typedData) || typeof chainId !== 'string' || !isHex(chainId)) {
    return eip712json;
  }

  if (hasUnsafeNumber) {
    throw new Error('Phantom cannot sign typed data with numbers that are not safe integers');
  }

  return JSON.stringify({ ...typedData, domain: { ...domain, chainId: hexToNumber(chainId) } });
};

/**
 * Strategy for EVM browser wallets (MetaMask, Rabby, Phantom, OKX, Trust, BitGet, Rainbow, Keplr EVM): accounts,
 * EIP-712 and `personal_sign` signing through the wallet's injected EIP-1193 provider.
 * Upstream also sends EVM transactions, waits for EVM receipts and adds/switches EVM networks.
 */
export class EvmWalletStrategy implements ConcreteWalletStrategy {
  public wallet: Wallet;
  public chainId: ChainId;
  public evmChainId: number;
  public evmProviders: Partial<Record<Wallet, BrowserEip1193Provider>> = {};
  private listeners: { accountChange?: (accounts: string[]) => void; chainIdChange?: (chainId: string) => void } = {};

  constructor(args: { chainId: ChainId; evmOptions: WalletStrategyEvmOptions; wallet: Wallet }) {
    if (!isEvmBrowserWallet(args.wallet)) {
      throw new WalletException(new Error(`Evm Wallet for ${args.wallet} is not supported.`));
    }

    if (typeof window !== 'undefined') {
      listenForEip6963Providers(this.evmProviders);
      requestEip6963Providers();
    }

    this.wallet = args.wallet;
    this.chainId = args.chainId;
    this.evmChainId = args.evmOptions.evmChainId;
  }

  async getWalletDeviceType(): Promise<WalletDeviceType> {
    return WalletDeviceType.Browser;
  }

  async enable(): Promise<boolean> {
    return true;
  }

  async disconnect(): Promise<void> {
    const { accountChange, chainIdChange } = this.listeners;

    if (accountChange) {
      (await this.getEthereum()).removeListener('accountsChanged', accountChange);
    }

    if (chainIdChange) {
      (await this.getEthereum()).removeListener('chainChanged', chainIdChange);
    }

    this.listeners = {};
  }

  async getAddresses(): Promise<string[]> {
    const ethereum = await this.getEthereum();

    try {
      const accounts = await ethereum.request({ method: 'eth_requestAccounts' });
      return Array.isArray(accounts) ? accounts.filter(account => typeof account === 'string') : [];
    } catch (e) {
      throw this.exception(e, 'get-accounts');
    }
  }

  async signEip712TypedData(eip712json: string, address: string): Promise<string> {
    const ethereum = await this.getEthereum();

    try {
      const typedData = this.wallet === Wallet.Phantom ? withNumericDomainChainId(eip712json) : eip712json;
      return String(
        await ethereum.request({ method: 'eth_signTypedData_v4', params: [getAddress(address), typedData] }),
      );
    } catch (e) {
      if (errorMessage(e).includes('Ledger: The signature doesnt match the right address')) {
        throw new WalletException(new Error('Please connect directly with Ledger to sign this transaction'), {
          contextModule: 'sign-transaction',
        });
      }

      throw this.exception(e, 'sign-transaction');
    }
  }

  async signCosmosTransaction(): Promise<DirectSignResponse> {
    throw new WalletException(new Error('This wallet does not support signing Cosmos transactions'), {
      contextModule: 'sign-transaction',
    });
  }

  async signArbitrary(signer: string, data: string | Uint8Array): Promise<string> {
    const ethereum = await this.getEthereum();

    try {
      const message = typeof data === 'string' && isHex(data) ? data : toHex(data);
      return String(await ethereum.request({ method: 'personal_sign', params: [message, getAddress(signer)] }));
    } catch (e) {
      throw this.exception(e, 'sign-arbitrary');
    }
  }

  async getEthereumChainId(): Promise<string> {
    const ethereum = await this.getEthereum();

    try {
      return String(await ethereum.request({ method: 'eth_chainId' }));
    } catch (e) {
      throw this.exception(e, 'get-chain-id');
    }
  }

  async getPubKey(): Promise<string> {
    throw new WalletException(new Error('You can only fetch PubKey from Cosmos native wallets'));
  }

  async onChainIdChanged(callback: (chainId: string) => void): Promise<void> {
    const ethereum = await this.getEthereum();

    this.listeners = { chainIdChange: callback };
    ethereum.on('chainChanged', callback);
  }

  async onAccountChange(callback: (accounts: string[]) => void): Promise<void> {
    const ethereum = await this.getEthereum();

    this.listeners = { accountChange: callback };
    ethereum.on('accountsChanged', callback);
  }

  private exception(e: unknown, contextModule: string): WalletException {
    return new WalletException(new Error(errorMessage(e)), { context: this.wallet, contextModule });
  }

  private async getEthereum(): Promise<BrowserEip1193Provider> {
    const provider = await getEvmProviderWithFallback(this.wallet, { providerCache: this.evmProviders });

    if (!provider) {
      throw new WalletException(new Error(`Please install the ${this.wallet} wallet extension.`), {
        context: this.wallet,
        contextModule: 'get-accounts',
      });
    }

    return provider;
  }
}
