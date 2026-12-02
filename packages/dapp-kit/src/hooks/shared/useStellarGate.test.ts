import { ChainKeys } from '@sodax/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const statusCheck = vi.fn();
const destinationCheck = vi.fn();

// Stubbing the child hooks keeps this a DOM-free assertion on the params the gate builds.
vi.mock('../sponsoring/useStellarAccountStatus.js', () => ({
  useStellarAccountStatus: (args: unknown) => statusCheck(args),
}));
vi.mock('./useStellarDestinationCheck.js', () => ({
  useStellarDestinationCheck: (args: unknown) => destinationCheck(args),
}));
vi.mock('../sponsoring/useActivateStellarAccount.js', () => ({
  useActivateStellarAccount: () => ({ mutateAsyncSafe: vi.fn(), isPending: false }),
}));
vi.mock('./useEstablishTrustline.js', () => ({
  useEstablishTrustline: () => ({ mutateAsyncSafe: vi.fn(), isPending: false }),
}));

const { useStellarGate } = await import('./useStellarGate.js');

const TOKEN = 'CBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ADDRESS = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

const idle = { isLoading: false, isError: false, data: undefined, error: null, refetch: vi.fn() };

const run = (destination: unknown, status: unknown, overrides: Record<string, unknown>) => {
  destinationCheck.mockReturnValue({ ...idle, ...(destination as object) });
  statusCheck.mockReturnValue({ ...idle, ...(status as object) });

  const gate = useStellarGate({
    dstChainKey: ChainKeys.STELLAR_MAINNET,
    token: TOKEN,
    amount: 1_000_000n,
    address: ADDRESS,
    walletProvider: undefined,
    ...overrides,
  } as never);

  return {
    gate,
    destinationParams: destinationCheck.mock.calls[0]?.[0]?.params,
    statusAddress: statusCheck.mock.calls[0]?.[0]?.params?.address,
  };
};

beforeEach(() => {
  statusCheck.mockReset();
  destinationCheck.mockReset();
});

describe('useStellarGate — driven by the SDK destination check', () => {
  it('asks the destination check for the gated address, token and amount', () => {
    expect(run({ isLoading: true }, {}, {}).destinationParams).toEqual({
      chainId: ChainKeys.STELLAR_MAINNET,
      token: TOKEN,
      address: ADDRESS,
      amount: 1_000_000n,
    });
  });

  it('passes a ready recipient without reading account status', () => {
    const { gate, statusAddress } = run({ data: { ready: true } }, {}, {});

    expect(statusAddress).toBeUndefined();
    expect(gate.blocksAction).toBe(false);
    expect(gate.error).toBeUndefined();
  });

  it('reports activation for a missing account', () => {
    const { gate, statusAddress } = run(
      { data: { ready: false, reason: 'account_not_found' } },
      { data: { exists: false, canAffordTrustline: false } },
      {},
    );

    expect(statusAddress).toBe(ADDRESS);
    expect(gate.needsActivation).toBe(true);
    expect(gate.blocksAction).toBe(true);
  });

  it.each(['no_trustline', 'trustline_limit'])('offers a trustline for a %s line the account can pay for', reason => {
    const { gate } = run({ data: { ready: false, reason } }, { data: { exists: true, canAffordTrustline: true } }, {});
    expect(gate.needsTrustline).toBe(true);
  });

  it('reports an unauthorized trustline as an issuer step, not one the user can add', () => {
    const { gate } = run(
      { data: { ready: false, reason: 'trustline_unauthorized' } },
      { data: { exists: true, canAffordTrustline: true } },
      {},
    );

    expect(gate.needsIssuerAuthorization).toBe(true);
    expect(gate.needsTrustline).toBe(false);
    expect(gate.blocksAction).toBe(true);
  });

  it('reports checkFailed with the error when the destination read fails', () => {
    const error = new Error('horizon down');
    const { gate } = run({ isError: true, error }, {}, {});

    expect(gate.checkFailed).toBe(true);
    expect(gate.error).toBe(error);
  });

  it('reads nothing for a non-Stellar destination', () => {
    const { gate, destinationParams, statusAddress } = run({}, {}, { dstChainKey: ChainKeys.SONIC_MAINNET });

    expect(destinationParams?.address).toBeUndefined();
    expect(statusAddress).toBeUndefined();
    expect(gate.isStellar).toBe(false);
    expect(gate.blocksAction).toBe(false);
  });
});
