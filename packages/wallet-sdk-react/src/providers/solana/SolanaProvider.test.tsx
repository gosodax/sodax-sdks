import { cleanup, render, waitFor } from '@testing-library/react';
import { ChainKeys } from '@sodax/types';
import { SolanaWalletProvider } from '@sodax/wallet-sdk-core';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import { getWallets } from '@wallet-standard/app';
import type { WalletAccount } from '@wallet-standard/base';
import type { StandardConnectOutput } from '@wallet-standard/features';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SodaxWalletProvider } from '@/SodaxWalletProvider.js';
import { useXWalletStore } from '@/useXWalletStore.js';
import { SolanaXService } from '@/xchains/solana/index.js';

const RPC_URL = 'https://rpc.example';
const keypair = Keypair.fromSeed(new Uint8Array(32).fill(1));
const address = keypair.publicKey.toBase58();

/** A browser extension registered through the Wallet Standard, holding a real key. */
function registerWallet(connect: () => Promise<void> = async () => {}): () => void {
  const chains = ['solana:mainnet'] as const;
  const features = ['solana:signTransaction', 'solana:signMessage'] as const;
  const account = { address, publicKey: keypair.publicKey.toBytes(), chains, features };
  let accounts: WalletAccount[] = [];
  return getWallets().register({
    version: '1.0.0',
    name: 'Mock',
    icon: 'data:image/svg+xml;base64,AA==',
    chains,
    get accounts() {
      return accounts;
    },
    features: {
      'standard:connect': {
        version: '1.0.0',
        connect: async (): Promise<StandardConnectOutput> => {
          await connect();
          accounts = [account];
          return { accounts };
        },
      },
      'standard:disconnect': {
        version: '1.0.0',
        disconnect: async () => {
          accounts = [];
        },
      },
      'standard:events': { version: '1.0.0', on: () => () => {} },
      'solana:signTransaction': {
        version: '1.0.0',
        supportedTransactionVersions: ['legacy', 0],
        signTransaction: async ({ transaction }: { transaction: Uint8Array }) => {
          const signed = VersionedTransaction.deserialize(transaction);
          signed.sign([keypair]);
          return [{ signedTransaction: signed.serialize() }];
        },
      },
      'solana:signMessage': {
        version: '1.0.0',
        signMessage: async ({ message }: { message: Uint8Array }) => [
          { signedMessage: message, signature: new Uint8Array(64).fill(7) },
        ],
      },
    },
  });
}

const config = {
  SOLANA: {
    chains: {
      [ChainKeys.SOLANA_MAINNET]: { rpcUrl: RPC_URL, defaults: { sendOptions: { skipPreflight: true } } },
    },
  },
};
const renderApp = (children?: ReactNode) =>
  render(<SodaxWalletProvider config={config}>{children}</SodaxWalletProvider>);

const store = () => useXWalletStore.getState();
const actions = () => {
  const found = store().chainActions.SOLANA;
  if (!found) throw new Error('Solana actions are not registered');
  return found;
};
const walletProvider = () => {
  const provider = store().walletProviders.SOLANA;
  if (!(provider instanceof SolanaWalletProvider)) throw new Error('No Solana wallet provider');
  return provider;
};
const connect = async () => {
  await actions().connect('Mock');
  await waitFor(() => expect(store().walletProviders.SOLANA).toBeDefined());
};

let unregister: () => void;
beforeEach(() => {
  // `act` holds renders back until it ends, but connecting waits for the render that selects the wallet.
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
  localStorage.clear();
  unregister = registerWallet();
});
afterEach(() => {
  cleanup();
  unregister();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SolanaProvider', () => {
  it('lists installed wallets and stores the connection, wallet provider and configured defaults', async () => {
    renderApp();
    expect(store().xConnectorsByChain.SOLANA?.map(({ id, isInstalled }) => [id, isInstalled])).toEqual([
      ['Mock', true],
    ]);
    expect(store().walletProviders.SOLANA).toBeUndefined();

    await connect();

    expect(store().xConnections.SOLANA).toEqual({
      xAccount: { address, xChainType: 'SOLANA' },
      xConnectorId: 'Mock',
    });
    const provider = walletProvider();
    expect(await provider.getWalletAddress()).toBe(address);
    expect(provider.connection.rpcEndpoint).toBe(RPC_URL);
    expect(SolanaXService.getInstance().connection?.rpcEndpoint).toBe(RPC_URL);
    expect(SolanaXService.getInstance().wallet?.publicKey?.toBase58()).toBe(address);

    const send = vi.spyOn(provider.connection, 'sendRawTransaction').mockResolvedValue('sig');
    await provider.sendTransaction([1]);
    expect(send).toHaveBeenCalledWith([1], { skipPreflight: true });
  });

  it("signs the app's transactions and messages with the connected wallet", async () => {
    renderApp();
    await connect();
    const unsigned = new VersionedTransaction(
      new TransactionMessage({
        payerKey: keypair.publicKey,
        recentBlockhash: PublicKey.default.toBase58(),
        instructions: [
          SystemProgram.transfer({ fromPubkey: keypair.publicKey, toPubkey: PublicKey.default, lamports: 1 }),
        ],
      }).compileToV0Message(),
    );
    const expected = VersionedTransaction.deserialize(unsigned.serialize());
    expected.sign([keypair]);

    expect(await walletProvider().signAndSerializeTransaction(unsigned)).toEqual(expected.serialize());
    expect(await actions().signMessage?.('hello')).toBe(Buffer.alloc(64, 7).toString('base64'));
  });

  it('clears the store on disconnect', async () => {
    renderApp();
    await connect();
    await actions().disconnect();
    await waitFor(() => expect(store().walletProviders.SOLANA).toBeUndefined());
    expect(store().xConnections.SOLANA).toBeUndefined();
  });

  it('rejects when the user declines', async () => {
    unregister();
    unregister = registerWallet(() => Promise.reject(new Error('User rejected')));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderApp();
    await expect(actions().connect('Mock')).rejects.toThrow('User rejected');
    expect(store().xConnections.SOLANA).toBeUndefined();
  });
});

describe('the ./solana-wallet-adapter entry', () => {
  it("gives @solana/wallet-adapter-react's own hooks this provider's wallet and connection", async () => {
    await import('@/solana-wallet-adapter/index.js');
    let hooks: { wallet: ReturnType<typeof useWallet>; connection: ReturnType<typeof useConnection> } | undefined;
    const App = () => {
      hooks = { wallet: useWallet(), connection: useConnection() };
      return null;
    };
    renderApp(<App />);
    expect(hooks?.wallet).toMatchObject({ connected: false, publicKey: null, autoConnect: true });

    await connect();

    expect(hooks?.wallet).toMatchObject({ connected: true, wallet: { adapter: { name: 'Mock' } } });
    expect(hooks?.wallet.publicKey?.equals(keypair.publicKey)).toBe(true);
    expect(hooks?.connection.connection).toBe(SolanaXService.getInstance().connection);

    await hooks?.wallet.disconnect();
    await waitFor(() => expect(store().xConnections.SOLANA).toBeUndefined());
  });
});
