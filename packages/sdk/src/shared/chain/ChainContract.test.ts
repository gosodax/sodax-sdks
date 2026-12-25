/**
 * A chain's contract is typed by its chain key: the wallet provider, the address, the raw transaction and the result
 * follow the key through `SpokeService` and through the contract itself, so a mismatch does not compile.
 */
import { describe, expectTypeOf, it } from 'vitest';
import type {
  ChainKeys,
  EvmRawTransaction,
  Hex,
  IStellarWalletProvider,
  Result,
  TronRawTransaction,
  TronRawWithdraw,
  WalletProviderSlot,
} from '@sodax/types';
import type { StellarSpokeService } from '../../chains/stellar/StellarSpokeService.js';
import type { Sodax } from '../entities/Sodax.js';
import type { DepositParams, GetDepositParams } from '../types/spoke-types.js';
import type { ChainContract, ChainContracts, ChainOperations, ChainQuestions } from './ChainContract.js';

type Arbitrum = typeof ChainKeys.ARBITRUM_MAINNET;
type Solana = typeof ChainKeys.SOLANA_MAINNET;
type Stellar = typeof ChainKeys.STELLAR_MAINNET;
type Tron = typeof ChainKeys.TRON_MAINNET;

// Type queries only: nothing reads them at runtime.
declare const arbitrum: ChainOperations<Arbitrum>;
declare const tron: ChainOperations<Tron>;

type Mismatches = {
  sodax: Sodax;
  contracts: ChainContracts;
  arbitrumKey: Arbitrum;
  deposit: DepositParams<Arbitrum, false>;
  rawDeposit: DepositParams<Arbitrum, true>;
  balance: GetDepositParams<Arbitrum>;
  stellarWallet: IStellarWalletProvider;
  solanaAddress: GetDepositParams<Solana>['srcAddress'];
};

/** Compiled and never run: a line under `@ts-expect-error` that starts to compile fails `pnpm checkTs`. */
async function mismatches(given: Mismatches): Promise<Hex[]> {
  const { sodax, contracts, arbitrumKey, deposit, rawDeposit, balance, stellarWallet, solanaAddress } = given;
  const contract = contracts[arbitrumKey];
  const hashes: Hex[] = [];

  // @ts-expect-error a Stellar wallet provider cannot sign an Arbitrum deposit
  await sodax.spoke.deposit({ ...deposit, walletProvider: stellarWallet });
  // @ts-expect-error the same through the contract
  await contract.operations.deposit({ ...deposit, walletProvider: stellarWallet });

  // @ts-expect-error a Solana address is not an Arbitrum address
  await sodax.spoke.getDeposit({ ...balance, srcAddress: solanaAddress });
  // @ts-expect-error the same through the contract
  await contract.operations.getDeposit({ ...balance, srcAddress: solanaAddress });

  const raw = await sodax.spoke.deposit(rawDeposit);
  // @ts-expect-error a raw deposit is an unsigned transaction, not a transaction hash
  if (raw.ok) hashes.push(raw.value);
  // @ts-expect-error the same through the contract
  hashes.push(await contract.operations.deposit(rawDeposit));

  // @ts-expect-error not a chain key
  sodax.spoke.getSpokeService('not-a-chain');
  // @ts-expect-error not a chain key
  void contracts['not-a-chain'];

  return hashes;
}

type Answered = ChainContract<Stellar>;
type Without<Q extends keyof ChainQuestions<Stellar>> = Omit<Answered, Q>;

/** Compiled and never run, like `mismatches`: every line is a contract that must not compile. */
function unanswered(given: {
  contract: Answered;
  withoutApproval: Without<'approval'>;
  withoutConfirmBeforeRelay: Without<'confirmBeforeRelay'>;
  withoutWithdrawalLimits: Without<'withdrawalLimits'>;
  withoutSimulationEncoding: Without<'simulationEncoding'>;
  withoutRawSender: Without<'rawSender'>;
}): Answered[] {
  const { contract } = given;
  return [
    // @ts-expect-error a chain that leaves a question out is not a contract
    given.withoutApproval,
    // @ts-expect-error
    given.withoutConfirmBeforeRelay,
    // @ts-expect-error
    given.withoutWithdrawalLimits,
    // @ts-expect-error
    given.withoutSimulationEncoding,
    // @ts-expect-error
    given.withoutRawSender,

    // @ts-expect-error an answer left `undefined` is not the answer "nothing to do", which is `null`
    { ...contract, approval: undefined },
    // @ts-expect-error a grant answers with a result, not with a bare yes
    { ...contract, approval: { ...contract.approval, isGranted: async () => true } },
    // @ts-expect-error a confirmation answers with a result
    { ...contract, confirmBeforeRelay: async () => true },
    // @ts-expect-error a limit is an amount, not a display string
    { ...contract, withdrawalLimits: { getLimit: async () => '5', getAvailable: async () => 6n } },
    // @ts-expect-error both the token and the asset manager are encoded
    { ...contract, simulationEncoding: () => ({ encodedToken: '0x' }) },
    // @ts-expect-error the sender behind a raw caller is an address, not a lookup
    { ...contract, rawSender: async (srcAddress: string) => srcAddress },
  ];
}

describe('a chain contract is typed by its chain key', () => {
  it("refuses another family's wallet provider or address, a raw result read as a hash, and an unknown chain key", () => {
    expectTypeOf(mismatches).toBeFunction();
  });

  it('gives each chain key its own contract and service', () => {
    expectTypeOf<ChainContracts[Stellar]>().toEqualTypeOf<ChainContract<Stellar>>();
    expectTypeOf<ChainContract<Stellar>['service']>().toEqualTypeOf<StellarSpokeService>();
    expectTypeOf<Parameters<ChainOperations<Stellar>['getDeposit']>[0]>().toEqualTypeOf<GetDepositParams<Stellar>>();
  });

  it('refuses a contract that leaves a question out or answers it in another shape', () => {
    expectTypeOf(unanswered).toBeFunction();
  });

  it('types a grant by its chain key and the raw flag', () => {
    type Grant<K extends Stellar | Arbitrum> = NonNullable<ChainContract<K>['approval']>['grant'];
    expectTypeOf<Parameters<Grant<Stellar>>[1]>().toEqualTypeOf<WalletProviderSlot<Stellar, boolean>>();
    expectTypeOf<Awaited<ReturnType<Grant<Arbitrum>>>>().toEqualTypeOf<Result<EvmRawTransaction | Hex>>();
    expectTypeOf<ChainContract<Stellar>['approval']>().toBeNullable();
  });

  it('ties the result of deposit and sendMessage to the raw flag', () => {
    expectTypeOf<Awaited<ReturnType<typeof arbitrum.deposit<true>>>>().toEqualTypeOf<EvmRawTransaction>();
    expectTypeOf<Awaited<ReturnType<typeof arbitrum.deposit<false>>>>().toEqualTypeOf<Hex>();
    expectTypeOf<Awaited<ReturnType<typeof tron.deposit<true>>>>().toEqualTypeOf<TronRawTransaction>();
    expectTypeOf<Awaited<ReturnType<typeof tron.sendMessage<true>>>>().toEqualTypeOf<TronRawWithdraw>();
    expectTypeOf<Awaited<ReturnType<typeof tron.sendMessage<false>>>>().toEqualTypeOf<string>();
  });
});
