import type { IStellarWalletProvider, StellarRawTransaction, StellarRawTransactionReceipt, XDR } from '@sodax/types';
import { Networks, Horizon, Transaction, TransactionBuilder, Keypair, rpc } from '@sodax/stellar-sdk';
import { BaseWalletProvider } from '../BaseWalletProvider.js';
import type {
  BrowserExtensionStellarWalletConfig,
  PrivateKeyStellarWalletConfig,
  StellarBrowserExtensionWallet,
  StellarNetwork,
  StellarPkWallet,
  StellarWallet,
  StellarWalletConfig,
  StellarWalletDefaults,
} from './types.js';

const STELLAR_HORIZON_URLS: { [key in StellarNetwork]: string } = {
  TESTNET: 'https://horizon-testnet.stellar.org',
  PUBLIC: 'https://horizon.stellar.org',
};

const STELLAR_SOROBAN_URLS: { [key in StellarNetwork]: string } = {
  TESTNET: 'https://soroban-testnet.stellar.org',
  PUBLIC: 'https://rpc.ankr.com/stellar_soroban',
};

const STELLAR_NETWORK_PASSPHRASES: { [key in StellarNetwork]: string } = {
  TESTNET: Networks.TESTNET,
  PUBLIC: Networks.PUBLIC,
};

const DEFAULT_POLL_INTERVAL = 2000;
const DEFAULT_POLL_TIMEOUT = 60_000;

const STELLAR_ERROR_CODES = {
  INVALID_CONFIG: 'INVALID_CONFIG',
  SIGN_TX_ERROR: 'SIGN_TX_ERROR',
  TX_RECEIPT_TIMEOUT: 'TX_RECEIPT_TIMEOUT',
  SEND_TX_ERROR: 'SEND_TX_ERROR',
  INVALID_NETWORK: 'INVALID_NETWORK',
  INVALID_PRIVATE_KEY: 'INVALID_PRIVATE_KEY',
} as const;

export class StellarWalletError extends Error {
  constructor(
    message: string,
    public readonly code: keyof typeof STELLAR_ERROR_CODES,
  ) {
    super(message);
    this.name = 'StellarWalletError';
  }
}

export function isPrivateKeyStellarWalletConfig(config: StellarWalletConfig): config is PrivateKeyStellarWalletConfig {
  return config.type === 'PRIVATE_KEY';
}

export function isBrowserExtensionStellarWalletConfig(
  config: StellarWalletConfig,
): config is BrowserExtensionStellarWalletConfig {
  return config.type === 'BROWSER_EXTENSION';
}

export function isStellarPkWallet(wallet: StellarWallet): wallet is StellarPkWallet {
  return wallet.type === 'PRIVATE_KEY';
}

export function isStellarBrowserExtensionWallet(wallet: StellarWallet): wallet is StellarBrowserExtensionWallet {
  return wallet.type === 'BROWSER_EXTENSION';
}

export function isValidStellarNetwork(network: string): network is StellarNetwork {
  return ['TESTNET', 'PUBLIC'].includes(network);
}

export function isValidStellarPrivateKey(privateKey: string): boolean {
  try {
    // Remove '0x' prefix if present
    const key = privateKey.startsWith('0x') ? privateKey.slice(2) : privateKey;
    Keypair.fromSecret(key);
    return true;
  } catch {
    return false;
  }
}

export class StellarWalletProvider extends BaseWalletProvider<StellarWalletDefaults> implements IStellarWalletProvider {
  public readonly chainType = 'STELLAR' as const;
  private readonly wallet: StellarWallet;
  private readonly server: Horizon.Server;
  private readonly sorobanServer: rpc.Server;
  private readonly networkPassphrase: string;

  constructor(config: StellarWalletConfig) {
    super(config.defaults);
    if (!isValidStellarNetwork(config.network)) {
      throw new StellarWalletError(`Invalid network: ${config.network}`, 'INVALID_NETWORK');
    }

    this.networkPassphrase = this.defaults.networkPassphrase ?? STELLAR_NETWORK_PASSPHRASES[config.network];
    this.server = new Horizon.Server(config.rpcUrl ?? STELLAR_HORIZON_URLS[config.network]);
    this.sorobanServer = new rpc.Server(config.sorobanRpcUrl ?? STELLAR_SOROBAN_URLS[config.network], {
      allowHttp: true,
    });

    if (isPrivateKeyStellarWalletConfig(config)) {
      if (!isValidStellarPrivateKey(config.privateKey)) {
        throw new StellarWalletError('Invalid private key format', 'INVALID_PRIVATE_KEY');
      }
      const privateKey = config.privateKey.startsWith('0x') ? config.privateKey.slice(2) : config.privateKey;
      this.wallet = { type: 'PRIVATE_KEY', keypair: Keypair.fromSecret(privateKey) };
      return;
    }

    if (isBrowserExtensionStellarWalletConfig(config)) {
      this.wallet = { type: 'BROWSER_EXTENSION', walletsKit: config.walletsKit };
      return;
    }

    throw new StellarWalletError('Invalid wallet configuration', 'INVALID_CONFIG');
  }

  public async getWalletAddress(): Promise<string> {
    try {
      if (isStellarPkWallet(this.wallet)) {
        return this.wallet.keypair.publicKey();
      }

      const { address } = await this.wallet.walletsKit.getAddress();
      return address;
    } catch (error) {
      throw new StellarWalletError(
        error instanceof Error ? error.message : 'Failed to get wallet address',
        'INVALID_CONFIG',
      );
    }
  }

  /**
   * Signs the given XDR-encoded transaction and returns the signed XDR.
   * @throws {StellarWalletError} with code `SIGN_TX_ERROR` if signing fails.
   */
  public async signTransaction(tx: XDR, options?: { address?: string }): Promise<XDR> {
    try {
      if (isStellarPkWallet(this.wallet)) {
        const publicKey = this.wallet.keypair.publicKey();
        // Never silently sign with a different key than the caller requested.
        if (options?.address !== undefined && options.address !== publicKey) {
          throw new StellarWalletError(
            `Cannot sign as ${options.address}: this provider holds the key for ${publicKey}`,
            'SIGN_TX_ERROR',
          );
        }
        // Parse the XDR transaction
        const transaction = new Transaction(tx, this.networkPassphrase);
        transaction.sign(this.wallet.keypair);
        return transaction.toXDR();
      }

      // Otherwise the extension may sign with a different active account.
      const { signedTxXdr } = await this.wallet.walletsKit.signTransaction(tx, {
        networkPassphrase: this.networkPassphrase,
        ...(options?.address !== undefined ? { address: options.address } : {}),
      });
      return signedTxXdr;
    } catch (error) {
      throw new StellarWalletError(
        error instanceof Error ? error.message : 'Failed to sign transaction',
        'SIGN_TX_ERROR',
      );
    }
  }

  /**
   * Broadcasts an already-signed XDR transaction via the Soroban RPC server.
   * @returns The transaction hash.
   * @throws {StellarWalletError} with code `SEND_TX_ERROR` if submission fails or the RPC returns an error status.
   */
  public async sendTransaction(signedTx: XDR): Promise<string> {
    try {
      const tx = TransactionBuilder.fromXDR(signedTx, this.networkPassphrase);
      const response = await this.sorobanServer.sendTransaction(tx);
      if (response.status === 'ERROR') {
        throw new StellarWalletError(`Failed to submit transaction: ${JSON.stringify(response)}`, 'SEND_TX_ERROR');
      }
      return response.hash;
    } catch (error) {
      if (error instanceof StellarWalletError) {
        throw error;
      }
      throw new StellarWalletError(
        error instanceof Error ? error.message : 'Failed to send transaction',
        'SEND_TX_ERROR',
      );
    }
  }

  /**
   * Signs and broadcasts an unsigned `StellarRawTransaction` (e.g. from the Swaps API).
   * @returns The transaction hash.
   * @throws {StellarWalletError} with code `SIGN_TX_ERROR` if signing fails, or `SEND_TX_ERROR` if broadcasting fails.
   */
  public async signAndSendTransaction(params: StellarRawTransaction): Promise<string> {
    const signedXdr = await this.signTransaction(params.data);
    return this.sendTransaction(signedXdr);
  }

  /**
   * Polls the Horizon server until the transaction is confirmed or the timeout is reached.
   * @throws {StellarWalletError} with code `TX_RECEIPT_TIMEOUT` if the transaction is not found within `pollTimeout` ms.
   */
  public async waitForTransactionReceipt(
    txHash: string,
    options?: Pick<StellarWalletDefaults, 'pollInterval' | 'pollTimeout'>,
  ): Promise<StellarRawTransactionReceipt> {
    const policy = this.mergeDefaults(options);
    const pollInterval = policy.pollInterval ?? DEFAULT_POLL_INTERVAL;
    const pollTimeout = policy.pollTimeout ?? DEFAULT_POLL_TIMEOUT;

    const startTime = Date.now();
    while (Date.now() - startTime < pollTimeout) {
      try {
        const tx = await this.server.transactions().transaction(txHash).call();
        return {
          ...tx,
          _links: { ...tx._links, transaction: tx._links.self },
        };
      } catch {
        await new Promise(resolve => setTimeout(resolve, pollInterval));
      }
    }
    throw new StellarWalletError(
      `Transaction receipt not found for hash ${txHash} after ${pollTimeout / 1000} seconds.`,
      'TX_RECEIPT_TIMEOUT',
    );
  }
}
