/**
 * Trustlines and accounts are read from Horizon (`server`), contract calls go through Soroban (`sorobanServer`); each
 * spy targets the right one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Account,
  Address as StellarAddress,
  Contract,
  type FeeBumpTransaction,
  MuxedAccount,
  Networks,
  SorobanDataBuilder,
  type Transaction,
  TransactionBuilder,
  nativeToScVal,
  scValToBigInt,
} from '@sodax/stellar-sdk';
import { Server as HorizonServer } from '@sodax/stellar-sdk/horizon';
import type * as rpc from '@sodax/stellar-sdk/rpc';
import type * as stellarXdr from '@sodax/stellar-sdk/xdr';
import { ChainKeys, spokeChainConfig, type Hex, type IStellarWalletProvider } from '@sodax/types';
import { checkStellarDestination } from '../../delivery/stellar-destination.js';
import { Sodax } from '../../Sodax.js';
import * as sleepModule from '../../shared/utils/sleep.js';
import { expectOk } from '../../test-utils/result.js';
import { serve, type Reply } from '../../test-utils/scriptedFetch.js';
import { mockStellarWalletProvider } from '../../test-utils/walletProviders.js';
import { CustomStellarAccount } from './StellarSpokeService.js';
import type { DepositParams, SendMessageParams } from '../../shared/types/spoke-types.js';
import { chains, features } from '../../all.js';

const sodax = new Sodax({ chains, features });
const stellarSpoke = sodax.spoke.stellar;

const STELLAR = ChainKeys.STELLAR_MAINNET;
const SONIC = ChainKeys.SONIC_MAINNET;

// REAL config — every consumer of these values in production reads from the same source.
const stellarConfig = spokeChainConfig[STELLAR];
const STELLAR_NATIVE = stellarConfig.nativeToken;
const STELLAR_BNUSD = stellarConfig.bnUSD;
const STELLAR_USDC = stellarConfig.supportedTokens.USDC.address;
const STELLAR_LEGACY_BNUSD = stellarConfig.supportedTokens.legacybnUSD.address;
const STELLAR_CONNECTION = stellarConfig.addresses.connection;
const STELLAR_ASSET_MGR = stellarConfig.addresses.assetManager;
const STELLAR_POLLING_MS = stellarConfig.pollingConfig.pollingIntervalMs;
const STELLAR_TIMEOUT_MS = stellarConfig.pollingConfig.maxTimeoutMs;
const STELLAR_PRIORITY_FEE = stellarConfig.priorityFee;
const STELLAR_BASE_FEE = stellarConfig.baseFee;
const STELLAR_TRUSTLINE_USDC = stellarConfig.trustlineConfigs.find(t => t.contractId === STELLAR_USDC);
if (!STELLAR_TRUSTLINE_USDC) throw new Error('test setup: USDC trustline config missing');

// Whole records from real config: the native branch compares `token.address` with `nativeToken`.
const XLM_TOKEN = stellarConfig.supportedTokens.XLM;
const USDC_TOKEN = stellarConfig.supportedTokens.USDC;
const BNUSD_TOKEN = stellarConfig.supportedTokens.bnUSD;
const SODA_TOKEN = stellarConfig.supportedTokens.SODA;

// Must be a valid strkey because the checksum is verified. Cast because `GetAddressType` declares Stellar addresses as
// `Hex`.
const SRC_ADDR = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN' as unknown as Hex;
const HUB_WALLET = '0x2222222222222222222222222222222222222222' as const;
const DST_ADDR = '0x3333333333333333333333333333333333333333' as const;
const TX_HASH = 'a'.repeat(64);

const NETWORK_PASSPHRASE = Networks.PUBLIC;
const NETWORK_RESPONSE: rpc.Api.GetNetworkResponse = {
  passphrase: NETWORK_PASSPHRASE,
  protocolVersion: '22',
};

// Signing echoes the XDR back: the SUT only feeds it into TransactionBuilder.fromXDR to broadcast.
let mockStellarProvider: IStellarWalletProvider;

// The real guards check only that `transactionData` and `restorePreamble.transactionData` exist, so an empty builder is
// enough.

const makeSorobanDataBuilder = (): SorobanDataBuilder => new SorobanDataBuilder();

const makeSimSuccess = (retval?: stellarXdr.ScVal): rpc.Api.SimulateTransactionSuccessResponse =>
  ({
    id: '1',
    latestLedger: 1,
    events: [],
    _parsed: true,
    transactionData: makeSorobanDataBuilder(),
    minResourceFee: '500',
    result: retval ? { auth: [], retval } : undefined,
  }) as unknown as rpc.Api.SimulateTransactionSuccessResponse;

const makeSimError = (errorMessage = 'simulation failed'): rpc.Api.SimulateTransactionErrorResponse =>
  ({
    id: '1',
    latestLedger: 1,
    events: [],
    _parsed: true,
    error: errorMessage,
  }) as unknown as rpc.Api.SimulateTransactionErrorResponse;

const makeSimRestore = (): rpc.Api.SimulateTransactionRestoreResponse =>
  ({
    ...makeSimSuccess(nativeToScVal(0n, { type: 'u128' })),
    restorePreamble: {
      minResourceFee: '200',
      transactionData: makeSorobanDataBuilder(),
    },
  }) as unknown as rpc.Api.SimulateTransactionRestoreResponse;

// Only `account_id` and `sequence` are read; the cast covers the unused Horizon fields.
const makeAccountResponse = (accountId: string, sequence = '100'): never =>
  ({ account_id: accountId, sequence }) as never;

const ACCOUNT_SEQUENCE = '100';

// `sorobanServer.getAccount` returns an `Account`; the spendable-balance path only calls
// `accountId()` and `sequenceNumber()` on it.
const makeSorobanAccount = (sequence = ACCOUNT_SEQUENCE): never =>
  ({ accountId: () => SRC_ADDR, sequenceNumber: () => sequence }) as never;

/** Includes a non-native balance line, so picking the first line instead of the native one fails. */
const makeHorizonAccount = (opts: {
  balance?: string;
  sellingLiabilities?: string;
  subentryCount?: number;
  numSponsoring?: number;
  numSponsored?: number;
  withNativeLine?: boolean;
}): never =>
  ({
    account_id: SRC_ADDR,
    sequence: ACCOUNT_SEQUENCE,
    subentry_count: opts.subentryCount ?? 0,
    num_sponsoring: opts.numSponsoring ?? 0,
    num_sponsored: opts.numSponsored ?? 0,
    balances: [
      { asset_type: 'credit_alphanum4', asset_code: 'USDC', balance: '5.0000000' },
      ...(opts.withNativeLine === false
        ? []
        : [
            {
              asset_type: 'native',
              balance: opts.balance ?? '0.0000000',
              buying_liabilities: '0.0000000',
              selling_liabilities: opts.sellingLiabilities ?? '0.0000000',
            },
          ]),
    ],
  }) as never;

const asTransaction = (tx: Transaction | FeeBumpTransaction | undefined): Transaction => {
  // `'operations' in tx` is a runtime guard only: FeeBumpTransaction declares the property too, so
  // TypeScript cannot narrow the union from it.
  if (!tx || !('operations' in tx)) throw new Error('test setup: expected a simulated Transaction');
  return tx as Transaction;
};

type HostFunction = Extract<
  stellarXdr.Operation['body'],
  { type: 'invokeHostFunction' }
>['invokeHostFunctionOp']['hostFunction'];

const invokeContractArgs = (hostFunction: HostFunction) => {
  if (hostFunction.type !== 'hostFunctionTypeInvokeContract') {
    throw new Error('test setup: expected an invoke-contract host function');
  }
  return hostFunction.invokeContract;
};

const operationContractCall = (op: stellarXdr.Operation) => {
  if (op.body.type !== 'invokeHostFunction') throw new Error('test setup: expected an invokeHostFunction operation');
  return invokeContractArgs(op.body.invokeHostFunctionOp.hostFunction);
};

const decodeContractCall = (tx: Transaction) => {
  const [operation] = tx.operations;
  if (!operation || operation.type !== 'invokeHostFunction') {
    throw new Error('test setup: expected an invokeHostFunction operation');
  }
  return invokeContractArgs(operation.func);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(sleepModule, 'sleep').mockResolvedValue(undefined);
  mockStellarProvider = mockStellarWalletProvider({
    signTransaction: vi.fn<IStellarWalletProvider['signTransaction']>(async xdr => xdr),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CustomStellarAccount', () => {
  it('increments, clones at, decrements and resets the running sequence, never below the start', () => {
    const account = new CustomStellarAccount({ account_id: SRC_ADDR, sequence: '42' });
    expect(account.getAccountId()).toBe(SRC_ADDR);
    expect(account.getSequenceNumber()).toBe(42n);

    account.incrementSequenceNumber();
    account.incrementSequenceNumber();
    expect(account.getSequenceNumber()).toBe(44n);
    expect(account.getStartingSequenceNumber()).toBe(42n);
    // The SUT instantiates via `new Account(..., this.sequenceNumber.toString())`, so the clone reports the bumped value.
    const clone = account.getAccountClone();
    expect(clone.accountId()).toBe(SRC_ADDR);
    expect(clone.sequenceNumber()).toBe('44');

    // decrementSequenceNumber steps back above the start, and throws at it.
    expect(() => account.decrementSequenceNumber()).not.toThrow();
    expect(account.getSequenceNumber()).toBe(43n);
    account.resetSequenceNumber();
    expect(account.getSequenceNumber()).toBe(42n);
    expect(() => account.decrementSequenceNumber()).toThrow(/cannot be decremented below the starting sequence number/);
    expect(account.getSequenceNumber()).toBe(42n);
  });
});

describe('StellarSpokeService.getBalance / getDeposit', () => {
  const stubAccount = () => new Account(SRC_ADDR, '100');
  const params = { srcChainKey: STELLAR, srcAddress: SRC_ADDR, token: STELLAR_BNUSD };

  it('decodes the simulated retval as a Number, which getDeposit coerces to bigint', async () => {
    vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork').mockResolvedValue(NETWORK_RESPONSE);
    vi.spyOn(stellarSpoke.sorobanServer, 'getAccount').mockResolvedValue(stubAccount());
    const retval = nativeToScVal(7_500n, { type: 'u128' });
    vi.spyOn(stellarSpoke.sorobanServer, 'simulateTransaction').mockResolvedValue(makeSimSuccess(retval));

    const balance = await stellarSpoke.getBalance(params);
    const deposit = await stellarSpoke.getDeposit(params);

    expect(balance).toBe(Number(scValToBigInt(retval)));
    expect(balance).toBe(7_500);
    expect(deposit).toBe(7_500n);
  });

  it('throws when the simulation is not a success, or succeeds without a retval', async () => {
    vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork').mockResolvedValue(NETWORK_RESPONSE);
    vi.spyOn(stellarSpoke.sorobanServer, 'getAccount').mockResolvedValue(stubAccount());
    vi.spyOn(stellarSpoke.sorobanServer, 'simulateTransaction')
      .mockResolvedValueOnce(makeSimError('boom'))
      // Success shape without `result` — the SUT's `if (resultValue)` falls through to the throw.
      .mockResolvedValueOnce(makeSimSuccess(undefined));

    await expect(stellarSpoke.getBalance(params)).rejects.toThrow('Failed to simulate transaction');
    await expect(stellarSpoke.getBalance(params)).rejects.toThrow('result undefined');
  });
});

describe('StellarSpokeService.buildPriorityStellarTransaction', () => {
  const buildOperation = () =>
    new Contract(STELLAR_ASSET_MGR).call(
      'transfer',
      nativeToScVal(StellarAddress.fromString(SRC_ADDR), { type: 'address' }),
    );

  it('returns [transaction, simulation] after both simulations succeed', async () => {
    const account = new CustomStellarAccount({ account_id: SRC_ADDR, sequence: '100' });
    const operation = buildOperation();
    const firstSim = makeSimSuccess(nativeToScVal(0n, { type: 'u128' }));
    const secondSim = makeSimSuccess(nativeToScVal(0n, { type: 'u128' }));
    const simSpy = vi
      .spyOn(stellarSpoke.sorobanServer, 'simulateTransaction')
      .mockResolvedValueOnce(firstSim)
      .mockResolvedValueOnce(secondSim);

    const [tx, sim] = await stellarSpoke.buildPriorityStellarTransaction(account, NETWORK_RESPONSE, operation);

    expect(simSpy).toHaveBeenCalledTimes(2);
    expect(sim).toBe(secondSim);
    const expectedFee = (
      BigInt(firstSim.minResourceFee) +
      BigInt(STELLAR_PRIORITY_FEE) +
      BigInt(STELLAR_BASE_FEE)
    ).toString();
    expect(tx.fee).toBe(expectedFee);
  });

  it('throws "Simulation error: ..." when the first simulation fails', async () => {
    const account = new CustomStellarAccount({ account_id: SRC_ADDR, sequence: '100' });
    const operation = buildOperation();
    vi.spyOn(stellarSpoke.sorobanServer, 'simulateTransaction').mockResolvedValueOnce(makeSimError('first sim error'));

    await expect(stellarSpoke.buildPriorityStellarTransaction(account, NETWORK_RESPONSE, operation)).rejects.toThrow(
      /^Simulation error:/,
    );
  });
});

describe('StellarSpokeService.buildDepositCall', () => {
  it("constructs an InvokeHostFunction op targeting the asset manager's `transfer`", () => {
    const op = stellarSpoke.buildDepositCall<true>({
      srcAddress: SRC_ADDR,
      srcChainKey: STELLAR,
      to: HUB_WALLET,
      token: STELLAR_BNUSD,
      amount: 1_000n,
      data: '0x' as Hex,
      raw: true,
    });

    // `Contract.call` always produces an InvokeHostFunction op; the function name is encoded
    // inside the host function args.
    const invokeArgs = operationContractCall(op);
    expect(invokeArgs.functionName.toString()).toBe('transfer');
    // First two args are user address + token address; pin them via fromScVal.
    const args = invokeArgs.args;
    expect(args.length).toBe(5);
    expect(StellarAddress.fromScVal(args[0]!).toString()).toBe(SRC_ADDR);
    expect(StellarAddress.fromScVal(args[1]!).toString()).toBe(STELLAR_BNUSD);
  });
});

describe('StellarSpokeService.buildSendMessageCall', () => {
  it("constructs an InvokeHostFunction op targeting the connection contract's `send_message`", () => {
    const op = stellarSpoke.buildSendMessageCall<true>({
      srcAddress: SRC_ADDR,
      srcChainKey: STELLAR,
      dstChainKey: SONIC,
      dstAddress: DST_ADDR,
      payload: '0xdeadbeef' as Hex,
      raw: true,
    });

    const invokeArgs = operationContractCall(op);
    expect(invokeArgs.functionName.toString()).toBe('send_message');
    // Target contract is the Stellar connection address from config (NOT assetManager — that
    // distinction surfaces as a regression if the wrong address is used).
    expect(StellarAddress.fromScAddress(invokeArgs.contractAddress).toString()).toBe(STELLAR_CONNECTION);
  });
});

describe('StellarSpokeService.sendMessage', () => {
  const sendMessageParams = <Raw extends boolean>(
    overrides: Partial<SendMessageParams<typeof STELLAR, Raw>>,
  ): SendMessageParams<typeof STELLAR, Raw> =>
    ({
      srcAddress: SRC_ADDR,
      srcChainKey: STELLAR,
      dstChainKey: SONIC,
      dstAddress: DST_ADDR,
      payload: '0xdeadbeef' as Hex,
      raw: false,
      walletProvider: mockStellarProvider,
      ...overrides,
    }) as SendMessageParams<typeof STELLAR, Raw>;

  it('raw=true returns the assembled rawTx; raw=false signs it via submitOrRestoreAndRetry and sends it', async () => {
    vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork').mockResolvedValue(NETWORK_RESPONSE);
    vi.spyOn(stellarSpoke.server, 'loadAccount').mockResolvedValue(makeAccountResponse(SRC_ADDR));
    // Two per call: buildPriorityStellarTransaction's fee + final sim.
    vi.spyOn(stellarSpoke.sorobanServer, 'simulateTransaction').mockResolvedValue(
      makeSimSuccess(nativeToScVal(0n, { type: 'u128' })),
    );

    const rawTx = await stellarSpoke.sendMessage(sendMessageParams<true>({ raw: true }));

    expect(rawTx.from).toBe(SRC_ADDR);
    // Inherited from v1: `to` is the asset manager although the operation targets the connection contract.
    expect(rawTx.to).toBe(STELLAR_ASSET_MGR);
    expect(rawTx.value).toBe(0n);
    expect(typeof rawTx.data).toBe('string');
    expect(rawTx.data.length).toBeGreaterThan(0);
    // The raw XDR must be a fully-assembled, parseable transaction (footprint + resource fees).
    // Guards the original `txMalformed` regression where the unassembled tx was returned.
    expect(() => TransactionBuilder.fromXDR(rawTx.data, NETWORK_PASSPHRASE)).not.toThrow();
    expect(mockStellarProvider.signTransaction).not.toHaveBeenCalled();

    const sendSpy = vi
      .spyOn(stellarSpoke.sorobanServer, 'sendTransaction')
      .mockResolvedValueOnce({ status: 'PENDING', hash: TX_HASH } as never);
    // signAndSendTransaction calls waitForTransactionReceipt with waitForTransaction=true.
    vi.spyOn(stellarSpoke.sorobanServer, 'getTransaction').mockResolvedValueOnce({
      status: 'SUCCESS',
    } as never);

    const hash = await stellarSpoke.sendMessage(
      sendMessageParams<false>({ raw: false, walletProvider: mockStellarProvider }),
    );

    expect(hash).toBe(TX_HASH);
    expect(mockStellarProvider.signTransaction).toHaveBeenCalledTimes(1);
    expect(sendSpy).toHaveBeenCalledTimes(1);
  });
});

describe('StellarSpokeService.deposit', () => {
  const depositParams = <Raw extends boolean>(
    overrides: Partial<DepositParams<typeof STELLAR, Raw>>,
  ): DepositParams<typeof STELLAR, Raw> =>
    ({
      srcAddress: SRC_ADDR,
      srcChainKey: STELLAR,
      to: HUB_WALLET,
      token: STELLAR_BNUSD,
      amount: 1_000n,
      data: '0x' as Hex,
      raw: false,
      walletProvider: mockStellarProvider,
      ...overrides,
    }) as DepositParams<typeof STELLAR, Raw>;

  it('raw=true returns the assembled rawTx with value=BigInt(amount); raw=false signs and sends it, returning the hash', async () => {
    vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork').mockResolvedValue(NETWORK_RESPONSE);
    vi.spyOn(stellarSpoke.server, 'loadAccount').mockResolvedValue(makeAccountResponse(SRC_ADDR));
    vi.spyOn(stellarSpoke.sorobanServer, 'simulateTransaction').mockResolvedValue(
      makeSimSuccess(nativeToScVal(0n, { type: 'u128' })),
    );

    const rawTx = await stellarSpoke.deposit(depositParams<true>({ raw: true, amount: 1_000n }));

    expect(rawTx.from).toBe(SRC_ADDR);
    expect(rawTx.to).toBe(STELLAR_ASSET_MGR);
    expect(rawTx.value).toBe(1_000n);
    expect(typeof rawTx.data).toBe('string');
    expect(rawTx.data.length).toBeGreaterThan(0);
    // The raw XDR must be a fully-assembled, parseable transaction (footprint + resource fees).
    // Guards the original `txMalformed` regression where the unassembled tx was returned.
    expect(() => TransactionBuilder.fromXDR(rawTx.data, NETWORK_PASSPHRASE)).not.toThrow();
    expect(mockStellarProvider.signTransaction).not.toHaveBeenCalled();

    vi.spyOn(stellarSpoke.sorobanServer, 'sendTransaction').mockResolvedValueOnce({
      status: 'PENDING',
      hash: TX_HASH,
    } as never);
    vi.spyOn(stellarSpoke.sorobanServer, 'getTransaction').mockResolvedValueOnce({
      status: 'SUCCESS',
    } as never);

    const hash = await stellarSpoke.deposit(depositParams<false>({ raw: false, walletProvider: mockStellarProvider }));

    expect(hash).toBe(TX_HASH);
    expect(mockStellarProvider.signTransaction).toHaveBeenCalledTimes(1);
  });
});

describe('StellarSpokeService.estimateGas', () => {
  // Build a tiny real XDR string so TransactionBuilder.fromXDR can parse it.
  const realTxXdr = (() => {
    return new TransactionBuilder(new Account(SRC_ADDR, '100'), {
      fee: STELLAR_BASE_FEE,
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(
        new Contract(STELLAR_ASSET_MGR).call(
          'transfer',
          nativeToScVal(StellarAddress.fromString(SRC_ADDR), { type: 'address' }),
        ),
      )
      .setTimeout(60)
      .build()
      .toXDR();
  })();

  it('returns BigInt(minResourceFee) on a successful simulation', async () => {
    vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork').mockResolvedValueOnce(NETWORK_RESPONSE);
    const sim = makeSimSuccess(nativeToScVal(0n, { type: 'u128' }));
    sim.minResourceFee = '12345';
    vi.spyOn(stellarSpoke.sorobanServer, 'simulateTransaction').mockResolvedValueOnce(sim);

    const result = await stellarSpoke.estimateGas({
      chainKey: STELLAR,
      tx: { from: SRC_ADDR, to: STELLAR_ASSET_MGR, value: 0n, data: realTxXdr },
    });

    expect(result).toBe(12_345n);
  });

  it('throws "Simulation error: ..." when the simulation fails', async () => {
    vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork').mockResolvedValueOnce(NETWORK_RESPONSE);
    vi.spyOn(stellarSpoke.sorobanServer, 'simulateTransaction').mockResolvedValueOnce(makeSimError('bad simulation'));

    await expect(
      stellarSpoke.estimateGas({
        chainKey: STELLAR,
        tx: { from: SRC_ADDR, to: STELLAR_ASSET_MGR, value: 0n, data: realTxXdr },
      }),
    ).rejects.toThrow(/^Simulation error:/);
  });
});

const horizonBalances = (balances: unknown[]) =>
  ({ accountId: () => ({ call: vi.fn().mockResolvedValueOnce({ balances }) }) }) as never;
const usdcLine = (limit: string, balance: string, isAuthorized = true) => ({
  limit,
  balance,
  is_authorized: isAuthorized,
  asset_code: STELLAR_TRUSTLINE_USDC.assetCode,
  asset_issuer: STELLAR_TRUSTLINE_USDC.assetIssuer,
});

describe('StellarSpokeService.hasSufficientTrustline', () => {
  it('short-circuits to true for native XLM (matched case-insensitively) and legacy bnUSD', async () => {
    const accounts = vi.spyOn(stellarSpoke.server, 'accounts');
    expect(await stellarSpoke.hasSufficientTrustline(STELLAR_NATIVE, 1_000n, SRC_ADDR)).toBe(true);
    // Both sides are lowercased; dropping that would re-route XLM through the Horizon lookup.
    expect(await stellarSpoke.hasSufficientTrustline(STELLAR_NATIVE.toLowerCase(), 1_000n, SRC_ADDR)).toBe(true);
    expect(await stellarSpoke.hasSufficientTrustline(STELLAR_LEGACY_BNUSD, 1_000n, SRC_ADDR)).toBe(true);
    expect(accounts).not.toHaveBeenCalled();
  });

  it('throws when no trustline config exists for the requested token', async () => {
    await expect(
      stellarSpoke.hasSufficientTrustline(
        'CDOESNOTEXIST00000000000000000000000000000000000000000000',
        1_000n,
        SRC_ADDR,
      ),
    ).rejects.toThrow(/Trustline config not found for token/);
  });

  it('returns whether (limit - balance) covers the requested amount, false without a balance line', async () => {
    vi.spyOn(stellarSpoke.server, 'accounts')
      .mockReturnValueOnce(horizonBalances([]))
      // limit=10 stroops, balance=9 stroops → ~1 stroop available; asked for 100 stroops.
      .mockReturnValueOnce(horizonBalances([usdcLine('0.0000010', '0.0000009')]))
      // limit=1000 XLM = 10_000_000_000 stroops; balance=0 → all of it available.
      .mockReturnValueOnce(horizonBalances([usdcLine('1000.0000000', '0.0000000')]));

    expect(await stellarSpoke.hasSufficientTrustline(STELLAR_USDC, 1_000n, SRC_ADDR)).toBe(false);
    expect(await stellarSpoke.hasSufficientTrustline(STELLAR_USDC, 100n, SRC_ADDR)).toBe(false);
    expect(await stellarSpoke.hasSufficientTrustline(STELLAR_USDC, 100n, SRC_ADDR)).toBe(true);
  });
});

describe('the trustline of a recipient, which core reads for a destination', () => {
  const account = (balances: unknown[]): Reply => ({ status: 200, json: { balances } });
  const requests = (sent: { method: string; url: string }[]) => sent.map(({ method, url }) => ({ method, url }));
  const byCore = (token: string, amount: bigint) =>
    sodax.spoke.readReceiptGrant({ chainKey: STELLAR, owner: SRC_ADDR, token, amount });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('answers as the Stellar service does, with the same request', async () => {
    const cases: [token: string, lines: unknown[]][] = [
      [STELLAR_NATIVE, []],
      [STELLAR_LEGACY_BNUSD, []],
      [STELLAR_USDC, []],
      // limit=10 stroops, balance=9 stroops → 1 stroop of room; asked for 100.
      [STELLAR_USDC, [usdcLine('0.0000010', '0.0000009')]],
      [STELLAR_USDC, [usdcLine('1000.0000000', '0.0000000')]],
      [STELLAR_USDC, [usdcLine('1000.0000000', '0.0000000', false)]],
    ];
    const answers: boolean[] = [];
    for (const [token, lines] of cases) {
      const byService = serve(() => account(lines));
      const answer = await stellarSpoke.hasSufficientTrustline(token, 100n, SRC_ADDR);
      const byDelivery = serve(() => account(lines));

      expect(await byCore(token, 100n), token).toEqual({ ok: true, value: answer });
      expect(requests(byDelivery), token).toEqual(requests(byService));
      answers.push(answer);
    }
    expect(answers).toEqual([true, true, false, false, true, true]);
  });

  it('fails where the Stellar service throws: no trustline config for the token, or no such account', async () => {
    serve(() => ({ status: 404, json: { status: 404 } }));
    const unknownToken = 'CDOESNOTEXIST00000000000000000000000000000000000000000000';

    await expect(stellarSpoke.hasSufficientTrustline(unknownToken, 100n, SRC_ADDR)).rejects.toThrow();
    await expect(stellarSpoke.hasSufficientTrustline(STELLAR_USDC, 100n, SRC_ADDR)).rejects.toThrow();
    expect(await byCore(unknownToken, 100n)).toMatchObject({
      ok: false,
      error: { message: expect.stringMatching(/Trustline config not found for token/) },
    });
    expect(await byCore(STELLAR_USDC, 100n)).toMatchObject({
      ok: false,
      error: { message: `Stellar account ${SRC_ADDR} does not exist` },
    });
  });

  it('is asked of no chain but Stellar', async () => {
    const sent = serve(() => account([]));
    expect(
      await sodax.spoke.readReceiptGrant({ chainKey: SONIC, owner: SRC_ADDR, token: STELLAR_USDC, amount: 1n }),
    ).toBeUndefined();
    expect(sent).toEqual([]);
  });
});

describe('StellarSpokeService.checkDestination', () => {
  const HORIZON = spokeChainConfig[STELLAR].horizonRpcUrl;
  const account = (balances: unknown[]): Reply => ({ status: 200, json: { balances } });
  const missing: Reply = { status: 404, json: { status: 404 } };
  const check = (token: string, amount = 100n, address: string = SRC_ADDR) =>
    stellarSpoke.checkDestination({ address, token, amount });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('passes a contract address without reading Horizon, since it holds assets without a trustline', async () => {
    const sent = serve(() => missing);
    expect(await check(STELLAR_USDC, 100n, STELLAR_USDC)).toEqual({ ready: true });
    expect(sent).toEqual([]);
  });

  it('refuses a missing account for every token, native XLM included', async () => {
    serve(() => missing);
    expect(await check(STELLAR_NATIVE)).toEqual({ ready: false, reason: 'account_not_found' });
    expect(await check(STELLAR_USDC)).toEqual({ ready: false, reason: 'account_not_found' });
  });

  it('passes native XLM to an existing account, and legacy bnUSD to any account without reading Horizon', async () => {
    const sent = serve(() => account([]));
    expect(await check(STELLAR_NATIVE)).toEqual({ ready: true });
    expect(await check(STELLAR_LEGACY_BNUSD)).toEqual({ ready: true });
    expect(sent).toHaveLength(1);
  });

  it('reads the base account of a muxed address', async () => {
    const muxed = new MuxedAccount(new Account(SRC_ADDR, '0'), '42').accountId();
    const sent = serve(() => account([]));

    expect(await check(STELLAR_NATIVE, 100n, muxed)).toEqual({ ready: true });
    expect(sent.map(({ method, url }) => ({ method, url }))).toEqual([
      { method: 'GET', url: `${HORIZON}/accounts/${SRC_ADDR}` },
    ]);
  });

  it('asks Horizon at the address the Stellar SDK asks, whatever path or query the Horizon URL carries', async () => {
    const horizonUrls = [
      'https://horizon.example',
      'https://horizon.example/',
      'https://horizon.example/v1/horizon',
      'https://horizon.example/v1/horizon/',
      'https://horizon.example?apikey=K',
      'https://horizon.example/v1/?apikey=K&region=eu',
    ];
    for (const horizonRpcUrl of horizonUrls) {
      const bySdk = serve(() => account([]));
      await new HorizonServer(horizonRpcUrl).accounts().accountId(SRC_ADDR).call();
      const byDelivery = serve(() => account([]));
      await checkStellarDestination(
        { ...spokeChainConfig[STELLAR], horizonRpcUrl },
        { address: SRC_ADDR, token: STELLAR_NATIVE, amount: 1n },
      );

      expect(
        byDelivery.map(({ method, url }) => ({ method, url })),
        horizonRpcUrl,
      ).toEqual(bySdk.map(({ method, url }) => ({ method, url })));
      expect(byDelivery, horizonRpcUrl).toHaveLength(1);
    }
  });

  it('classifies a missing, unauthorized, full or roomy trustline', async () => {
    const lines = [
      [],
      [usdcLine('1000.0000000', '0.0000000', false)],
      // limit=10 stroops, balance=9 stroops → 1 stroop of room.
      [usdcLine('0.0000010', '0.0000009')],
      [usdcLine('1000.0000000', '0.0000000')],
    ];
    serve((_sent, nth) => account(lines[nth - 1] ?? []));

    expect(await check(STELLAR_USDC)).toEqual({ ready: false, reason: 'no_trustline' });
    expect(await check(STELLAR_USDC)).toEqual({ ready: false, reason: 'trustline_unauthorized' });
    expect(await check(STELLAR_USDC)).toEqual({ ready: false, reason: 'trustline_limit' });
    expect(await check(STELLAR_USDC)).toEqual({ ready: true });
  });

  it('fails closed on a Horizon read that is not a 404', async () => {
    serve(() => ({ status: 503 }));
    await expect(check(STELLAR_USDC)).rejects.toThrow(/HTTP 503/);
  });
});

describe('StellarSpokeService.requestTrustline', () => {
  it('throws when the asset is not in trustlineConfigs', async () => {
    await expect(
      stellarSpoke.requestTrustline({
        srcAddress: SRC_ADDR,
        srcChainKey: STELLAR,
        token: 'CDOESNOTEXIST00000000000000000000000000000000000000000000',
        amount: 1_000n,
        raw: true,
      }),
    ).rejects.toThrow(/not found. Cannot proceed with trustline/);
  });

  it('raw=true returns a changeTrust rawTx with value=amount; raw=false signs and sends it, returning the hash', async () => {
    vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork').mockResolvedValue(NETWORK_RESPONSE);
    vi.spyOn(stellarSpoke.server, 'loadAccount').mockResolvedValue(makeAccountResponse(SRC_ADDR));
    const params = { srcAddress: SRC_ADDR, srcChainKey: STELLAR, token: STELLAR_USDC, amount: 5_000n } as const;

    const rawTx = await stellarSpoke.requestTrustline<true>({ ...params, raw: true });

    expect(rawTx.from).toBe(SRC_ADDR);
    expect(rawTx.to).toBe(STELLAR_ASSET_MGR);
    expect(rawTx.value).toBe(5_000n);
    expect(typeof rawTx.data).toBe('string');
    expect(rawTx.data.length).toBeGreaterThan(0);
    // changeTrust is a classic operation (no Soroban assembly), but the raw XDR must still be a
    // valid, parseable transaction envelope.
    expect(() => TransactionBuilder.fromXDR(rawTx.data, NETWORK_PASSPHRASE)).not.toThrow();
    expect(mockStellarProvider.signTransaction).not.toHaveBeenCalled();

    vi.spyOn(stellarSpoke.sorobanServer, 'sendTransaction').mockResolvedValueOnce({
      status: 'PENDING',
      hash: TX_HASH,
    } as never);
    vi.spyOn(stellarSpoke.sorobanServer, 'getTransaction').mockResolvedValueOnce({
      status: 'SUCCESS',
    } as never);

    const hash = await stellarSpoke.requestTrustline({ ...params, raw: false, walletProvider: mockStellarProvider });

    expect(hash).toBe(TX_HASH);
    expect(mockStellarProvider.signTransaction).toHaveBeenCalledTimes(1);
  });
});

describe('StellarSpokeService.submitOrRestoreAndRetry', () => {
  const buildOperation = () =>
    new Contract(STELLAR_ASSET_MGR).call(
      'transfer',
      nativeToScVal(StellarAddress.fromString(SRC_ADDR), { type: 'address' }),
    );

  const buildTx = () =>
    new TransactionBuilder(new Account(SRC_ADDR, '100'), {
      fee: STELLAR_BASE_FEE,
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(buildOperation())
      .setTimeout(60)
      .build();

  it('throws when the (provided) simulation is a failure', async () => {
    const account = new CustomStellarAccount({ account_id: SRC_ADDR, sequence: '100' });
    await expect(
      stellarSpoke.submitOrRestoreAndRetry(
        mockStellarProvider,
        account,
        NETWORK_RESPONSE,
        buildTx(),
        buildOperation(),
        makeSimError('boom'),
      ),
    ).rejects.toThrow(/Simulation Failed/);
  });

  it('restore path: runs the restore tx, then re-signs and sends the original op with bumped sequence', async () => {
    const account = new CustomStellarAccount({ account_id: SRC_ADDR, sequence: '100' });
    const restoreHash = 'b'.repeat(64);
    const sendSpy = vi
      .spyOn(stellarSpoke.sorobanServer, 'sendTransaction')
      .mockResolvedValueOnce({ status: 'PENDING', hash: restoreHash } as never)
      .mockResolvedValueOnce({ status: 'PENDING', hash: TX_HASH } as never);
    vi.spyOn(stellarSpoke.sorobanServer, 'getTransaction')
      .mockResolvedValueOnce({ status: 'SUCCESS' } as never)
      .mockResolvedValueOnce({ status: 'SUCCESS' } as never);

    const hash = await stellarSpoke.submitOrRestoreAndRetry(
      mockStellarProvider,
      account,
      NETWORK_RESPONSE,
      buildTx(),
      buildOperation(),
      makeSimRestore(),
    );

    // Final returned hash is the resend hash, NOT the restore hash.
    expect(hash).toBe(TX_HASH);
    expect(sendSpy).toHaveBeenCalledTimes(2);
    // signTransaction also called twice (restore + resend).
    expect(mockStellarProvider.signTransaction).toHaveBeenCalledTimes(2);
  });
});

describe('StellarSpokeService.signAndSendTransaction', () => {
  const buildTx = () =>
    new TransactionBuilder(new Account(SRC_ADDR, '100'), {
      fee: STELLAR_BASE_FEE,
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(
        new Contract(STELLAR_ASSET_MGR).call(
          'transfer',
          nativeToScVal(StellarAddress.fromString(SRC_ADDR), { type: 'address' }),
        ),
      )
      .setTimeout(60)
      .build();

  it('waitForTransaction=false: signs, sends and returns the hash without polling getTransaction', async () => {
    const sendSpy = vi.spyOn(stellarSpoke.sorobanServer, 'sendTransaction').mockResolvedValueOnce({
      status: 'PENDING',
      hash: TX_HASH,
    } as never);
    const getSpy = vi.spyOn(stellarSpoke.sorobanServer, 'getTransaction');

    const hash = await stellarSpoke.signAndSendTransaction(mockStellarProvider, buildTx(), false);

    expect(hash).toBe(TX_HASH);
    expect(mockStellarProvider.signTransaction).toHaveBeenCalledTimes(1);
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(getSpy).not.toHaveBeenCalled();
  });

  it('throws (stringified response) when sendTransaction returns status=ERROR', async () => {
    vi.spyOn(stellarSpoke.sorobanServer, 'sendTransaction').mockResolvedValueOnce({
      status: 'ERROR',
      hash: TX_HASH,
      errorResult: 'BAD',
    } as never);

    await expect(stellarSpoke.signAndSendTransaction(mockStellarProvider, buildTx(), false)).rejects.toThrow(
      /"status": "ERROR"/,
    );
  });
});

describe('StellarSpokeService.waitForTransactionReceipt', () => {
  it('returns status:success with the raw receipt, polling on past a transient getTransaction throw', async () => {
    const receipt = { status: 'SUCCESS', latestLedger: 1 };
    vi.spyOn(stellarSpoke.sorobanServer, 'getTransaction')
      .mockRejectedValueOnce(new Error('transient network blip'))
      .mockResolvedValueOnce(receipt as never);

    const result = await stellarSpoke.waitForTransactionReceipt({
      chainKey: STELLAR,
      txHash: TX_HASH,
      pollingIntervalMs: 10,
      maxTimeoutMs: 1_000,
    });

    const value = expectOk(result);
    expect(value.status === 'success' && value.receipt).toBe(receipt);
  });

  it('FAILED: returns status:failure with a stringified-receipt Error', async () => {
    const receipt = { status: 'FAILED', latestLedger: 1, applicationOrder: 1 };
    vi.spyOn(stellarSpoke.sorobanServer, 'getTransaction').mockResolvedValueOnce(receipt as never);

    const result = await stellarSpoke.waitForTransactionReceipt({ chainKey: STELLAR, txHash: TX_HASH });

    const value = expectOk(result);
    if (value.status !== 'failure') throw new Error('expected failure');
    expect(value.error.message).toContain('Transaction failed');
    expect(value.error.message).toContain('FAILED');
  });

  it('NOT_FOUND repeatedly: makes round(maxTimeoutMs / pollingIntervalMs) attempts, from the caller or config, then times out', async () => {
    const getSpy = vi
      .spyOn(stellarSpoke.sorobanServer, 'getTransaction')
      .mockResolvedValue({ status: 'NOT_FOUND' } as never);

    const custom = expectOk(
      await stellarSpoke.waitForTransactionReceipt({
        chainKey: STELLAR,
        txHash: TX_HASH,
        pollingIntervalMs: 10,
        maxTimeoutMs: 50,
      }),
    );
    expect(custom.status).toBe('timeout');
    if (custom.status !== 'timeout') return;
    expect(custom.error.message).toContain('was not confirmed within');
    expect(getSpy).toHaveBeenCalledTimes(5);

    // The polling interval is only observable as the number of `getTransaction` calls before
    // timeout; pin the defaults against the real config to catch a regression in fallback wiring.
    getSpy.mockClear();
    const defaults = expectOk(await stellarSpoke.waitForTransactionReceipt({ chainKey: STELLAR, txHash: TX_HASH }));
    expect(defaults.status).toBe('timeout');
    expect(getSpy).toHaveBeenCalledTimes(Math.round(STELLAR_TIMEOUT_MS / STELLAR_POLLING_MS));
  });
});

// Native XLM reports the spendable amount: balance minus `(2 + subentries + sponsoring - sponsored) * 0.5` XLM and
// selling liabilities.

describe('StellarSpokeService.getWalletBalance', () => {
  const readXlm = () => stellarSpoke.getWalletBalance({ srcChainKey: STELLAR, srcAddress: SRC_ADDR, token: XLM_TOKEN });
  const readUsdc = () =>
    stellarSpoke.getWalletBalance({ srcChainKey: STELLAR, srcAddress: SRC_ADDR, token: USDC_TOKEN });

  it('native XLM: parses the decimal Horizon balance to stroops, less the 2-slot base reserve and selling liabilities', async () => {
    // The whole native branch hangs off the config XLM token being the native token.
    expect(XLM_TOKEN.address).toBe(STELLAR_NATIVE);
    expect(USDC_TOKEN.address).not.toBe(STELLAR_NATIVE);
    const loadSpy = vi
      .spyOn(stellarSpoke.server, 'loadAccount')
      .mockResolvedValueOnce(makeHorizonAccount({ balance: '198.8944970' }))
      .mockResolvedValueOnce(makeHorizonAccount({ balance: '198.8944970', sellingLiabilities: '1.5000000' }));
    const networkSpy = vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork');
    const accountSpy = vi.spyOn(stellarSpoke.sorobanServer, 'getAccount');

    // 198.8944970 XLM = 1_988_944_970 stroops, less the 2 * 0.5 XLM account reserve.
    expect(await readXlm()).toBe(1_978_944_970n);
    // ...and less 15_000_000 stroops of selling liabilities, which offers already commit.
    expect(await readXlm()).toBe(1_963_944_970n);
    // The user's account, not the asset manager's — the difference from getBalance/getDeposit.
    expect(loadSpy).toHaveBeenCalledWith(SRC_ADDR);
    // Native resolves entirely on Horizon; a Soroban round-trip here would be pure latency.
    expect(networkSpy).not.toHaveBeenCalled();
    expect(accountSpy).not.toHaveBeenCalled();
  });

  it('counts subentries and sponsorships in the reserve, frees sponsored reserves, and floors the reserve at zero', async () => {
    vi.spyOn(stellarSpoke.server, 'loadAccount')
      .mockResolvedValueOnce(
        makeHorizonAccount({ balance: '198.8944970', subentryCount: 3, numSponsoring: 1, numSponsored: 0 }),
      )
      .mockResolvedValueOnce(
        makeHorizonAccount({ balance: '198.8944970', subentryCount: 3, numSponsoring: 1, numSponsored: 2 }),
      )
      .mockResolvedValueOnce(makeHorizonAccount({ balance: '1.0000000', numSponsored: 5 }));

    // (2 + 3 + 1) slots * 0.5 XLM = 30_000_000 stroops
    expect(await readXlm()).toBe(1_958_944_970n);
    // The two sponsored reserves are funded by the sponsor, so they free 2 * 0.5 XLM for the user.
    expect(await readXlm()).toBe(1_968_944_970n);
    // 2 + 0 + 0 - 5 is negative; a signed reserve would inflate the balance above what exists.
    expect(await readXlm()).toBe(10_000_000n);
  });

  it('returns 0n when the reserve meets or exceeds the balance, or the account has no native line', async () => {
    vi.spyOn(stellarSpoke.server, 'loadAccount')
      .mockResolvedValueOnce(makeHorizonAccount({ balance: '0.5000000' }))
      // Exactly at the reserve: nothing is spendable, and the amount must not go negative.
      .mockResolvedValueOnce(makeHorizonAccount({ balance: '1.0000000' }))
      .mockResolvedValueOnce(makeHorizonAccount({ withNativeLine: false }));

    expect(await readXlm()).toBe(0n);
    expect(await readXlm()).toBe(0n);
    expect(await readXlm()).toBe(0n);
  });

  it('non-native token: simulates the token contract `balance` with the user as the holder', async () => {
    vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork').mockResolvedValueOnce(NETWORK_RESPONSE);
    vi.spyOn(stellarSpoke.sorobanServer, 'getAccount').mockResolvedValueOnce(makeSorobanAccount());
    const simSpy = vi
      .spyOn(stellarSpoke.sorobanServer, 'simulateTransaction')
      .mockResolvedValueOnce(makeSimSuccess(nativeToScVal(4_200n, { type: 'i128' })));
    const loadSpy = vi.spyOn(stellarSpoke.server, 'loadAccount');

    expect(await readUsdc()).toBe(4_200n);
    expect(loadSpy).not.toHaveBeenCalled();

    const call = decodeContractCall(asTransaction(simSpy.mock.calls[0]?.[0]));
    expect(call.functionName.toString()).toBe('balance');
    // The token contract itself is the callee, not the asset manager.
    expect(StellarAddress.fromScAddress(call.contractAddress).toString()).toBe(USDC_TOKEN.address);
    const [holder] = call.args;
    if (!holder) throw new Error('expected a holder argument');
    // The holder is the user; getBalance passes the same argument for the asset manager instead.
    expect(StellarAddress.fromScVal(holder).toString()).toBe(SRC_ADDR);
  });

  it('rejects, rather than fabricating 0n, when the simulation fails or succeeds without a retval', async () => {
    vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork').mockResolvedValue(NETWORK_RESPONSE);
    vi.spyOn(stellarSpoke.sorobanServer, 'getAccount').mockResolvedValue(makeSorobanAccount());
    vi.spyOn(stellarSpoke.sorobanServer, 'simulateTransaction')
      .mockResolvedValueOnce(makeSimError('boom'))
      .mockResolvedValueOnce(makeSimSuccess(undefined));

    // `0n` means a confirmed on-chain zero, so a failed or malformed read must not produce one.
    await expect(readUsdc()).rejects.toThrow('Failed to simulate transaction');
    await expect(readUsdc()).rejects.toThrow('simulation returned no result');
  });
});

// An unreadable token collapses to `0n`, so the logged warning is the only sign of a failure. A batch that reads
// nothing at all throws.

describe('StellarSpokeService.getWalletBalances', () => {
  const SOROBAN_TOKENS = [USDC_TOKEN, BNUSD_TOKEN, SODA_TOKEN];

  it('fetches the network and source account once per Soroban batch, giving each builder its own Account clone', async () => {
    const networkSpy = vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork').mockResolvedValue(NETWORK_RESPONSE);
    const accountSpy = vi.spyOn(stellarSpoke.sorobanServer, 'getAccount').mockResolvedValue(makeSorobanAccount());
    const simSpy = vi
      .spyOn(stellarSpoke.sorobanServer, 'simulateTransaction')
      .mockResolvedValue(makeSimSuccess(nativeToScVal(11n, { type: 'i128' })));

    const result = await stellarSpoke.getWalletBalances({
      srcChainKey: STELLAR,
      srcAddress: SRC_ADDR,
      tokens: SOROBAN_TOKENS,
    });

    expect(Object.keys(result)).toHaveLength(3);
    // One simulation per token, but only one passphrase + account round-trip for the whole batch.
    expect(simSpy).toHaveBeenCalledTimes(3);
    expect(networkSpy).toHaveBeenCalledTimes(1);
    expect(accountSpy).toHaveBeenCalledTimes(1);
    // `build()` bumps its source account, so a shared Account would hand the concurrent builders
    // interleaved sequences; each clone starts from the fetched sequence instead.
    const expectedSequence = (BigInt(ACCOUNT_SEQUENCE) + 1n).toString();
    const sequences = simSpy.mock.calls.map(([tx]) => asTransaction(tx).sequence);
    expect(sequences).toEqual([expectedSequence, expectedSequence, expectedSequence]);
    // ...and each simulation still targets its own token contract.
    const callees = simSpy.mock.calls.map(([tx]) =>
      StellarAddress.fromScAddress(decodeContractCall(asTransaction(tx)).contractAddress).toString(),
    );
    expect(callees).toEqual(SOROBAN_TOKENS.map(token => token.address));
  });

  it('issues no Soroban calls for an all-native batch, and no calls at all for an empty one', async () => {
    const loadSpy = vi
      .spyOn(stellarSpoke.server, 'loadAccount')
      .mockResolvedValueOnce(makeHorizonAccount({ balance: '3.0000000' }));
    const networkSpy = vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork');
    const accountSpy = vi.spyOn(stellarSpoke.sorobanServer, 'getAccount');

    expect(await stellarSpoke.getWalletBalances({ srcChainKey: STELLAR, srcAddress: SRC_ADDR, tokens: [] })).toEqual(
      {},
    );
    expect(loadSpy).not.toHaveBeenCalled();

    const result = await stellarSpoke.getWalletBalances({
      srcChainKey: STELLAR,
      srcAddress: SRC_ADDR,
      tokens: [XLM_TOKEN],
    });

    expect(result).toEqual({ [XLM_TOKEN.address]: 20_000_000n });
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(networkSpy).not.toHaveBeenCalled();
    expect(accountSpy).not.toHaveBeenCalled();
  });

  it('reports a Horizon failure as a logged native 0n while the Soroban tokens resolve', async () => {
    const warnSpy = vi.spyOn(sodax.config.logger, 'warn').mockImplementation(() => {});
    const horizonError = new Error('Horizon 503');
    vi.spyOn(stellarSpoke.server, 'loadAccount').mockRejectedValueOnce(horizonError);
    vi.spyOn(stellarSpoke.sorobanServer, 'getNetwork').mockResolvedValue(NETWORK_RESPONSE);
    vi.spyOn(stellarSpoke.sorobanServer, 'getAccount').mockResolvedValue(makeSorobanAccount());
    vi.spyOn(stellarSpoke.sorobanServer, 'simulateTransaction').mockResolvedValue(
      makeSimSuccess(nativeToScVal(88n, { type: 'i128' })),
    );

    const result = await stellarSpoke.getWalletBalances({
      srcChainKey: STELLAR,
      srcAddress: SRC_ADDR,
      tokens: [XLM_TOKEN, USDC_TOKEN],
    });

    expect(result).toEqual({
      [XLM_TOKEN.address]: 0n,
      [USDC_TOKEN.address]: 88n,
    });
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('balance read failed'),
      expect.objectContaining({ chainKey: STELLAR, token: XLM_TOKEN.address, error: horizonError.message }),
    );
  });
});
