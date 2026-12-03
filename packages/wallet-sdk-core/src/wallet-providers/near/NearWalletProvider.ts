import { Account, JsonRpcProvider, KeyPairSigner, actions } from 'near-api-js';
import type { KeyPairString, Provider } from 'near-api-js';
import { UnknownTransactionError } from 'near-api-js/rpc-errors';
import type { INearWalletProvider, CallContractParams, JsonObject, NearRawTransaction } from '@sodax/types';
import type { NearConnector } from '@hot-labs/near-connect';
import { BaseWalletProvider } from '../BaseWalletProvider.js';
import type {
  BrowserExtensionNearWalletConfig,
  NearTxExecutionStatus,
  NearWalletConfig,
  NearWalletDefaults,
  PrivateKeyNearWalletConfig,
} from './types.js';

const DEFAULT_THROW_ON_FAILURE = true;
const DEFAULT_WAIT_UNTIL: NearTxExecutionStatus = 'FINAL';
const DEFAULT_RPC_URLS: Record<'mainnet' | 'testnet', string> = {
  mainnet: 'https://free.rpc.fastnear.com',
  testnet: 'https://test.rpc.fastnear.com',
};
/** How long a wallet-returned hash may stay unknown to the RPC (propagation lag) before it is rejected. */
const TX_LOOKUP_TIMEOUT_MS = 20_000;
const TX_LOOKUP_INTERVAL_MS = 1_000;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * `JsonObject` from @sodax/types and `Record<string, unknown>` from near-api-js are
 * structurally compatible (both arbitrary string-keyed objects). This helper isolates
 * the type bridge in one place; runtime is identity (no copy, no validation).
 */
function jsonObjectToArgs(args: JsonObject): Record<string, unknown> {
  return args as Record<string, unknown>;
}

/** A signed tx whose hash the NEAR RPC never confirmed; `txHash` is kept so a caller can check it later instead of resubmitting. */
export class NearTxNotConfirmedError extends Error {
  constructor(
    message: string,
    public readonly txHash: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'NearTxNotConfirmedError';
  }
}

export function isPrivateKeyNearWalletConfig(config: NearWalletConfig): config is PrivateKeyNearWalletConfig {
  return 'rpcUrl' in config && 'accountId' in config && 'privateKey' in config;
}

export function isBrowserExtensionNearWalletConfig(
  config: NearWalletConfig,
): config is BrowserExtensionNearWalletConfig {
  return 'wallet' in config;
}

export class NearWalletProvider extends BaseWalletProvider<NearWalletDefaults> implements INearWalletProvider {
  public readonly chainType = 'NEAR' as const;
  public readonly account?: Account;
  public readonly rpcProvider?: JsonRpcProvider;
  private readonly wallet?: NearConnector;
  private readonly walletRpcUrl?: string;

  constructor(config: NearWalletConfig) {
    super(config.defaults);

    if (isPrivateKeyNearWalletConfig(config)) {
      this.rpcProvider = new JsonRpcProvider({ url: config.rpcUrl });
      const signer = KeyPairSigner.fromSecretKey(config.privateKey as KeyPairString);
      this.account = new Account(config.accountId, this.rpcProvider, signer);
      return;
    }

    if (isBrowserExtensionNearWalletConfig(config)) {
      this.wallet = config.wallet;
      this.walletRpcUrl = config.rpcUrl;
      return;
    }

    throw new Error('Invalid Near wallet config');
  }

  async getWalletAddress(): Promise<string> {
    if (this.account) {
      return this.account.accountId;
    }
    if (this.wallet) {
      const connectedWallet = await this.wallet.getConnectedWallet();
      if (!connectedWallet) {
        throw new Error('No wallet connected');
      }
      const accounts = connectedWallet.accounts;
      if (accounts.length === 0 || accounts[0] === undefined) {
        throw new Error('No accounts found in wallet');
      }
      return accounts[0].accountId;
    }
    throw new Error('Wallet not initialized');
  }

  async getRawTransaction(params: CallContractParams): Promise<NearRawTransaction> {
    const signerId = await this.getWalletAddress();
    return { signerId, params } satisfies NearRawTransaction;
  }

  async signAndSubmitTxn(transaction: NearRawTransaction, options?: NearWalletDefaults): Promise<string> {
    const policy = this.mergeDefaults(options);
    const throwOnFailure = policy.throwOnFailure ?? DEFAULT_THROW_ON_FAILURE;
    const waitUntil = policy.waitUntil ?? DEFAULT_WAIT_UNTIL;
    // Resolve `undefined` when caller and defaults both omit, so the PK path can fall through
    // to near-api-js's built-in gas/deposit defaults (passing `0n` would mean "spend zero gas").
    const gas = transaction.params.gas ?? policy.gasDefault;
    const deposit = transaction.params.deposit ?? policy.depositDefault;

    if (this.account) {
      const res = await this.account.signAndSendTransaction({
        receiverId: transaction.params.contractId,
        actions: [actions.functionCall(transaction.params.method, transaction.params.args, gas, deposit)],
        throwOnFailure,
        waitUntil,
      });
      const walletLabel = `private-key account ${this.account.accountId}`;
      return this.confirmKnownToRpc(
        this.account.provider,
        res?.transaction_outcome?.id,
        this.account.accountId,
        walletLabel,
      );
    }

    if (this.wallet) {
      const signerId = await this.getWalletAddress();
      const connectedWallet = await this.wallet.getConnectedWallet();
      if (!connectedWallet) {
        throw new Error('No wallet connected');
      }

      const res = await connectedWallet.wallet.signAndSendTransaction({
        signerId,
        receiverId: transaction.params.contractId,
        actions: [
          {
            type: 'FunctionCall',
            params: {
              methodName: transaction.params.method,
              args: jsonObjectToArgs(transaction.params.args),
              gas: gas?.toString() ?? '0',
              deposit: deposit?.toString() ?? '0',
            },
          },
        ],
      });
      const walletLabel = `NEAR wallet "${connectedWallet.wallet.manifest?.name ?? 'unknown'}"`;
      return this.confirmKnownToRpc(this.browserRpcProvider(), res?.transaction_outcome?.id, signerId, walletLabel);
    }

    throw new Error('Wallet not initialized');
  }

  private browserRpcProvider(): JsonRpcProvider {
    const network = this.wallet?.network === 'testnet' ? 'testnet' : 'mainnet';
    const url = this.walletRpcUrl ?? this.wallet?.providers?.[network]?.[0] ?? DEFAULT_RPC_URLS[network];
    return new JsonRpcProvider({ url });
  }

  /** Resolves `txHash` only once the RPC has the transaction; a wallet-reported id the network never saw is rejected. */
  private async confirmKnownToRpc(
    rpc: Pick<Provider, 'viewTransactionStatus'>,
    txHash: string | undefined,
    signerId: string,
    walletLabel: string,
  ): Promise<string> {
    if (!txHash) {
      throw new Error(`${walletLabel} returned no transaction hash`);
    }
    const deadline = Date.now() + TX_LOOKUP_TIMEOUT_MS;
    let lastError: unknown;
    while (true) {
      try {
        await rpc.viewTransactionStatus({ txHash, accountId: signerId, waitUntil: 'NONE' });
        return txHash;
      } catch (error) {
        lastError = error;
      }
      if (Date.now() >= deadline) break;
      await sleep(TX_LOOKUP_INTERVAL_MS);
    }
    const reason =
      lastError instanceof UnknownTransactionError
        ? 'which the NEAR network does not know'
        : 'which could not be confirmed with the NEAR RPC';
    throw new NearTxNotConfirmedError(`${walletLabel} returned transaction ${txHash}, ${reason}`, txHash, {
      cause: lastError,
    });
  }
}
