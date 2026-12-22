import type { WalletAccount } from '@wallet-standard/base';
import type { StandardEventsChangeProperties } from '@wallet-standard/features';
import { vi } from 'vitest';
import { VersionedTransaction } from '../src/core/transaction.js';
import { keypairFromSeed } from './library.js';

type Options = {
  name?: string;
  seed?: number;
  features?: `solana:${string}`[];
  chains?: `solana:${string}`[];
  /** Approved on an earlier visit, so a silent connect succeeds. */
  trusted?: boolean;
  /** Decodes and signs legacy web3.js transactions; versioned ones are signed here. */
  signLegacy?: (bytes: Uint8Array, secretKey: Uint8Array) => Uint8Array;
};

const DEFAULT_FEATURES: `solana:${string}`[] = ['solana:signTransaction', 'solana:signMessage'];

/** A Wallet Standard wallet that holds a real key and signs with it. */
export function createMockWallet(options: Options = {}) {
  const {
    name = 'Mock',
    seed = 1,
    features = DEFAULT_FEATURES,
    chains = ['solana:mainnet'],
    trusted = false,
  } = options;
  const listeners = new Set<(change: StandardEventsChangeProperties) => void>();
  let accounts: WalletAccount[] = [];

  const accountOf = (accountSeed: number): WalletAccount => {
    const { publicKey } = keypairFromSeed(new Uint8Array(32).fill(accountSeed));
    return { address: publicKey.toBase58(), publicKey: publicKey.toBytes(), chains, features };
  };
  const { secretKey, publicKey } = keypairFromSeed(new Uint8Array(32).fill(seed));

  const connect = vi.fn(async (input?: { silent?: boolean }) => {
    if (!input?.silent || trusted) accounts = [accountOf(seed)];
    return { accounts };
  });
  const disconnect = vi.fn(async () => {
    accounts = [];
  });
  const signTransaction = vi.fn(async (...inputs: { transaction: Uint8Array }[]) =>
    inputs.map(({ transaction }) => {
      if (options.signLegacy) return { signedTransaction: options.signLegacy(transaction, secretKey) };
      const decoded = VersionedTransaction.deserialize(transaction);
      decoded.sign([{ publicKey, secretKey }]);
      return { signedTransaction: decoded.serialize() };
    }),
  );
  const signAndSendTransaction = vi.fn(async (..._inputs: { options?: object }[]) => [
    { signature: new Uint8Array(64).fill(9) },
  ]);
  const signMessage = vi.fn(async ({ message }: { message: Uint8Array }) => [
    { signedMessage: message, signature: new Uint8Array(64).fill(7) },
  ]);
  const signIn = vi.fn(async (_input: object) => {
    accounts = [accountOf(seed)];
    return [{ account: accountOf(seed), signedMessage: new Uint8Array(1), signature: new Uint8Array(64) }];
  });

  const supportedTransactionVersions = ['legacy', 0] as const;
  const solanaFeatures = {
    'solana:signTransaction': { version: '1.0.0', supportedTransactionVersions, signTransaction },
    'solana:signAndSendTransaction': { version: '1.0.0', supportedTransactionVersions, signAndSendTransaction },
    'solana:signMessage': { version: '1.0.0', signMessage },
    'solana:signIn': { version: '1.0.0', signIn },
  };
  const change = (next: WalletAccount[]) => {
    accounts = next;
    for (const listener of listeners) listener({ accounts });
  };

  return {
    calls: { connect, disconnect, signTransaction, signAndSendTransaction, signMessage, signIn },
    address: publicKey.toBase58(),
    addressOf: (accountSeed: number) => accountOf(accountSeed).address,
    switchAccount: (accountSeed: number) => change([accountOf(accountSeed)]),
    lock: () => change([]),
    listenerCount: () => listeners.size,
    wallet: {
      version: '1.0.0' as const,
      name,
      icon: 'data:image/svg+xml;base64,AA==' as const,
      chains,
      get accounts() {
        return accounts;
      },
      features: {
        'standard:connect': { version: '1.0.0' as const, connect },
        'standard:disconnect': { version: '1.0.0' as const, disconnect },
        'standard:events': {
          version: '1.0.0' as const,
          on: (_event: 'change', listener: (change: StandardEventsChangeProperties) => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
        ...Object.fromEntries(
          Object.entries(solanaFeatures).filter(([feature]) => features.some(name => name === feature)),
        ),
      },
    },
  };
}
