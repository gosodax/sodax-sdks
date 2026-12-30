import { ChainKeys, type IBitcoinWalletProvider, type SavedBitcoinPayment } from '@sodax/sdk';
import { QueryClient, type UseMutationOptions, type UseQueryOptions } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { useBitcoinMaxDeposit } from './useBitcoinMaxDeposit.js';
import { type BitcoinPaymentVars, useBitcoinPayment } from './useBitcoinPayment.js';

type Order = { walletAddress: string; amount: bigint };
type Mutation = UseMutationOptions<SavedBitcoinPayment, Error, BitcoinPaymentVars<Order> | undefined>;

const bitcoinMpc = { signPayment: vi.fn(), resumePayment: vi.fn(), getMaxDepositAmount: vi.fn() };
const mutations: Mutation[] = [];
const queries: UseQueryOptions[] = [];
let queryClient: QueryClient;

vi.mock('../shared/useSodaxContext.js', () => ({ useSodaxContext: () => ({ sodax: { spoke: { bitcoinMpc } } }) }));
vi.mock('react', async importOriginal => ({
  ...(await importOriginal<typeof import('react')>()),
  useCallback: (fn: unknown) => fn,
  useMemo: (make: () => unknown) => make(),
}));
vi.mock('@tanstack/react-query', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => queryClient,
  useQuery: (options: UseQueryOptions) => {
    queries.push(options);
    return {};
  },
  useMutation: (options: Mutation) => {
    mutations.push(options);
    return {};
  },
}));

const KEY = 'btc-swap';
const submit = vi.fn();
const saved = { txHash: 'aa'.repeat(32), rawTx: '0200', order: { walletAddress: 'bc1q', amount: '3000' } };
const walletProvider: Pick<IBitcoinWalletProvider, 'signTransaction'> = { signTransaction: vi.fn() };
const vars: BitcoinPaymentVars<Order> = {
  psbt: 'psbt',
  srcAddress: 'bc1q',
  amount: 3_000n,
  walletProvider,
  order: { walletAddress: 'bc1q', amount: 3_000n },
};

const run = (key: 'pay' | 'resume', variables?: BitcoinPaymentVars<Order>) => {
  const options = mutations.find(({ mutationKey }) => mutationKey?.[2] === key);
  if (!options) throw new Error(`no ${key} mutation`);
  return queryClient.getMutationCache().build(queryClient, options).execute(variables);
};

beforeEach(() => {
  vi.clearAllMocks();
  mutations.length = 0;
  queries.length = 0;
  queryClient = new QueryClient();
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  });
  bitcoinMpc.signPayment.mockImplementation(async ({ store }) => {
    store.save(saved);
    return { ok: true, value: saved };
  });
  bitcoinMpc.resumePayment.mockImplementation(async ({ store }) => ({ ok: true, value: store.load() }));
  useBitcoinPayment<Order>({ params: { storageKey: KEY, submit } });
});

it('pay signs and saves, then sends and submits, and shows the payment at once', async () => {
  await expect(run('pay', vars)).resolves.toEqual(saved);
  expect(bitcoinMpc.signPayment).toHaveBeenCalledWith(expect.objectContaining(vars));
  expect(bitcoinMpc.resumePayment).toHaveBeenCalledWith(expect.objectContaining({ submit }));
  expect(queryClient.getQueryData(['bitcoin', 'payment', KEY])).toEqual(saved);
});

it('pay sends nothing when signing fails', async () => {
  bitcoinMpc.signPayment.mockResolvedValue({ ok: false, error: new Error('User rejected') });
  await expect(run('pay', vars)).rejects.toThrow('User rejected');
  expect(bitcoinMpc.resumePayment).not.toHaveBeenCalled();
});

it('keeps the payment when sending fails, and resume finishes it without signing again', async () => {
  bitcoinMpc.resumePayment.mockResolvedValueOnce({ ok: false, error: new Error('Failed to fetch') });
  await expect(run('pay', vars)).rejects.toThrow('Failed to fetch');
  expect(queryClient.getQueryData(['bitcoin', 'payment', KEY])).toEqual(saved);

  await expect(run('resume')).resolves.toEqual(saved);
  expect(bitcoinMpc.signPayment).toHaveBeenCalledTimes(1);
});

it('pay runs once and shows its own error, also when the app retries mutations', async () => {
  queryClient.setDefaultOptions({ mutations: { retry: 2, retryDelay: 0 } });
  mutations.length = 0;
  useBitcoinPayment<Order>({ params: { storageKey: KEY, submit } });
  bitcoinMpc.resumePayment.mockResolvedValue({ ok: false, error: new Error('api down') });
  await expect(run('pay', vars)).rejects.toThrow('api down');
  expect(bitcoinMpc.signPayment).toHaveBeenCalledTimes(1);
});

it('clear forgets the payment', async () => {
  const { clear } = useBitcoinPayment<Order>({ params: { storageKey: KEY, submit } });
  await run('pay', vars);
  clear(saved.txHash);
  expect(queryClient.getQueryData(['bitcoin', 'payment', KEY])).toBeNull();
  expect(localStorage.getItem(KEY)).toBeNull();
});

it.each([
  {
    name: 'an address that can pay',
    chainKey: ChainKeys.BITCOIN_MPC_MAINNET,
    address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
    enabled: true,
  },
  {
    name: 'a 3… address',
    chainKey: ChainKeys.BITCOIN_MPC_MAINNET,
    address: '3P14159f73E4gFr7JterCCQh9QjiTjiZrG',
    enabled: false,
  },
  { name: 'no address', chainKey: ChainKeys.BITCOIN_MPC_MAINNET, address: undefined, enabled: false },
  { name: 'another chain', chainKey: ChainKeys.BASE_MAINNET, address: '0x1', enabled: false },
])('useBitcoinMaxDeposit reads for $name: $enabled', ({ chainKey, address, enabled }) => {
  queries.length = 0;
  useBitcoinMaxDeposit({ params: { chainKey, address } });
  expect(queries[0]?.enabled).toBe(enabled);
});
