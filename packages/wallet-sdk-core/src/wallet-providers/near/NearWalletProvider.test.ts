import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { NearRawTransaction, TransferArgs } from '@sodax/types';
import { UnknownTransactionError } from 'near-api-js/rpc-errors';
import type { NearConnector } from '@hot-labs/near-connect';

const signAndSendTransaction = vi.fn().mockResolvedValue({ transaction_outcome: { id: 'near-tx-id' } });
const functionCall = vi.fn().mockReturnValue({ kind: 'functionCall' });
const viewTransactionStatus = vi.fn().mockResolvedValue({});
const rpcUrls: string[] = [];

const TRANSFER_ARGS: TransferArgs = { token: 't', to: [], amount: '0', data: [] };

vi.mock('near-api-js', () => ({
  Account: class {
    public readonly signAndSendTransaction = signAndSendTransaction;
    constructor(
      public readonly accountId: string,
      public readonly provider: unknown,
      _signer: unknown,
    ) {}
  },
  JsonRpcProvider: class {
    public readonly viewTransactionStatus = viewTransactionStatus;
    constructor({ url }: { url: string }) {
      rpcUrls.push(url);
    }
  },
  KeyPairSigner: { fromSecretKey: vi.fn().mockReturnValue({}) },
  actions: { functionCall },
}));

const { NearWalletProvider, NearTxNotConfirmedError } = await import('./NearWalletProvider.js');

const RPC_URL = 'https://rpc.mainnet.near.org';
const ACCOUNT_ID = 'alice.near';
const PRIVATE_KEY = 'ed25519:abc';
const CONTRACT_ID = 'contract.near';

function makeTransaction(overrides?: Partial<{ gas: bigint; deposit: bigint }>): NearRawTransaction {
  return {
    signerId: ACCOUNT_ID,
    params: {
      contractId: CONTRACT_ID,
      method: 'do_thing',
      args: TRANSFER_ARGS,
      gas: overrides?.gas,
      deposit: overrides?.deposit,
    },
  };
}

function makeProvider(defaults?: ConstructorParameters<typeof NearWalletProvider>[0]['defaults']) {
  return new NearWalletProvider({
    rpcUrl: RPC_URL,
    accountId: ACCOUNT_ID,
    privateKey: PRIVATE_KEY,
    defaults,
  });
}

describe('NearWalletProvider', () => {
  describe('constructor', () => {
    it('initializes with private-key and browser-extension configs', () => {
      const pkProvider = makeProvider();
      expect(pkProvider.chainType).toBe('NEAR');
      expect(pkProvider.account).toBeDefined();

      // biome-ignore lint/suspicious/noExplicitAny: mocked NearConnector
      const wallet: any = { getConnectedWallet: vi.fn() };
      expect(new NearWalletProvider({ wallet }).chainType).toBe('NEAR');
    });

    it('throws on invalid config', () => {
      expect(() => new NearWalletProvider({} as never)).toThrow('Invalid Near wallet config');
    });
  });

  describe('signAndSubmitTxn — option merge (PK path)', () => {
    beforeEach(() => {
      signAndSendTransaction.mockClear();
      functionCall.mockClear();
    });

    it('resolves throwOnFailure/waitUntil: per-call options > defaults > true/FINAL', async () => {
      await makeProvider().signAndSubmitTxn(makeTransaction());
      const withDefaults = makeProvider({ throwOnFailure: false, waitUntil: 'INCLUDED' });
      await withDefaults.signAndSubmitTxn(makeTransaction());
      await withDefaults.signAndSubmitTxn(makeTransaction(), { throwOnFailure: true, waitUntil: 'EXECUTED' });

      const calls = signAndSendTransaction.mock.calls.map(([call]) => [call.throwOnFailure, call.waitUntil]);
      expect(calls).toEqual([
        [true, 'FINAL'],
        [false, 'INCLUDED'],
        [true, 'EXECUTED'],
      ]);
    });

    it('resolves functionCall gas/deposit: transaction params > defaults > undefined', async () => {
      await makeProvider().signAndSubmitTxn(makeTransaction());
      const withDefaults = makeProvider({ gasDefault: 100_000_000_000_000n, depositDefault: 7n });
      await withDefaults.signAndSubmitTxn(makeTransaction());
      await withDefaults.signAndSubmitTxn(makeTransaction({ gas: 1n, deposit: 2n }));

      // functionCall(method, args, gas, deposit)
      const gasAndDeposit = functionCall.mock.calls.map(args => [args[2], args[3]]);
      expect(gasAndDeposit).toEqual([
        [undefined, undefined],
        [100_000_000_000_000n, 7n],
        [1n, 2n],
      ]);
    });
  });

  describe('signAndSubmitTxn — returns only hashes the NEAR RPC knows', () => {
    const WALLET_TX_ID = 'wallet-tx-id';
    const walletSignAndSend = vi.fn();

    function makeBrowserProvider(opts?: { rpcUrl?: string; providers?: { mainnet?: string[] } }) {
      const connectedWallet = {
        wallet: { manifest: { name: 'Mock Wallet' }, signAndSendTransaction: walletSignAndSend },
        accounts: [{ accountId: ACCOUNT_ID }],
      };
      const stub = {
        network: 'mainnet',
        providers: opts?.providers ?? { mainnet: [] },
        getConnectedWallet: vi.fn().mockResolvedValue(connectedWallet),
      };
      // Stubs only the three connector fields the provider reads, not a full NearConnector.
      const wallet = stub as unknown as NearConnector;
      return new NearWalletProvider({ wallet, rpcUrl: opts?.rpcUrl });
    }

    beforeEach(() => {
      vi.useFakeTimers();
      viewTransactionStatus.mockReset().mockResolvedValue({});
      walletSignAndSend.mockReset().mockResolvedValue({ transaction_outcome: { id: WALLET_TX_ID } });
      rpcUrls.length = 0;
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    async function settle<T>(promise: Promise<T>): Promise<PromiseSettledResult<T>> {
      const settled = Promise.allSettled([promise]);
      await vi.runAllTimersAsync();
      const [result] = await settled;
      if (!result) throw new Error('unreachable');
      return result;
    }

    it('PK path: returns the hash once the RPC knows the tx, looked up by the signer', async () => {
      expect(await makeProvider().signAndSubmitTxn(makeTransaction())).toBe('near-tx-id');
      expect(viewTransactionStatus).toHaveBeenCalledWith({
        txHash: 'near-tx-id',
        accountId: ACCOUNT_ID,
        waitUntil: 'NONE',
      });
    });

    it('browser path: returns the wallet hash once the configured RPC knows the tx', async () => {
      const provider = makeBrowserProvider({ rpcUrl: 'https://rpc.example' });
      expect(await provider.signAndSubmitTxn(makeTransaction())).toBe(WALLET_TX_ID);
      expect(rpcUrls).toEqual(['https://rpc.example']);
    });

    it("browser path: falls back to the connector's provider, then to a public RPC", async () => {
      await makeBrowserProvider({ providers: { mainnet: ['https://connector.rpc'] } }).signAndSubmitTxn(
        makeTransaction(),
      );
      await makeBrowserProvider().signAndSubmitTxn(makeTransaction());
      expect(rpcUrls).toEqual(['https://connector.rpc', 'https://free.rpc.fastnear.com']);
    });

    it('a hash the RPC learns of after propagation lag is still returned', async () => {
      viewTransactionStatus
        .mockRejectedValueOnce(new UnknownTransactionError(WALLET_TX_ID))
        .mockRejectedValueOnce(new UnknownTransactionError(WALLET_TX_ID))
        .mockResolvedValueOnce({});
      const result = await settle(makeBrowserProvider().signAndSubmitTxn(makeTransaction()));
      expect(result).toEqual({ status: 'fulfilled', value: WALLET_TX_ID });
    });

    it('a wallet id the network does not have → rejects naming the wallet, never returning the id', async () => {
      viewTransactionStatus.mockRejectedValue(new UnknownTransactionError(WALLET_TX_ID));
      const result = await settle(makeBrowserProvider().signAndSubmitTxn(makeTransaction()));
      expect(result.status).toBe('rejected');
      if (result.status !== 'rejected') return;
      expect(result.reason.message).toBe(
        `NEAR wallet "Mock Wallet" returned transaction ${WALLET_TX_ID}, which the NEAR network does not know`,
      );
      expect(result.reason.cause).toBeInstanceOf(UnknownTransactionError);
      expect(result.reason).toBeInstanceOf(NearTxNotConfirmedError);
      expect(result.reason.txHash).toBe(WALLET_TX_ID);
    });

    it('an unreachable RPC → rejects as unconfirmed, naming the wallet', async () => {
      viewTransactionStatus.mockRejectedValue(new Error('fetch failed'));
      const result = await settle(makeProvider().signAndSubmitTxn(makeTransaction()));
      expect(result.status).toBe('rejected');
      if (result.status !== 'rejected') return;
      expect(result.reason.message).toBe(
        `private-key account ${ACCOUNT_ID} returned transaction near-tx-id, which could not be confirmed with the NEAR RPC`,
      );
      expect(result.reason).toMatchObject({ name: 'NearTxNotConfirmedError', txHash: 'near-tx-id' });
    });

    it('a wallet response without a transaction id → rejects without an RPC lookup', async () => {
      walletSignAndSend.mockResolvedValue({});
      await expect(makeBrowserProvider().signAndSubmitTxn(makeTransaction())).rejects.toThrow(
        'NEAR wallet "Mock Wallet" returned no transaction hash',
      );
      expect(viewTransactionStatus).not.toHaveBeenCalled();
    });
  });
});
