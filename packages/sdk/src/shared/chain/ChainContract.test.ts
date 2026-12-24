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
  TronRawTransaction,
  TronRawWithdraw,
} from '@sodax/types';
import type { StellarSpokeService } from '../../chains/stellar/StellarSpokeService.js';
import type { Sodax } from '../entities/Sodax.js';
import type { DepositParams, GetDepositParams } from '../types/spoke-types.js';
import type { ChainContract, ChainContracts, ChainOperations } from './ChainContract.js';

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

describe('a chain contract is typed by its chain key', () => {
  it("refuses another family's wallet provider or address, a raw result read as a hash, and an unknown chain key", () => {
    expectTypeOf(mismatches).toBeFunction();
  });

  it('gives each chain key its own contract and service', () => {
    expectTypeOf<ChainContracts[Stellar]>().toEqualTypeOf<ChainContract<Stellar>>();
    expectTypeOf<ChainContract<Stellar>['service']>().toEqualTypeOf<StellarSpokeService>();
    expectTypeOf<Parameters<ChainOperations<Stellar>['getDeposit']>[0]>().toEqualTypeOf<GetDepositParams<Stellar>>();
  });

  it('ties the result of deposit and sendMessage to the raw flag', () => {
    expectTypeOf<Awaited<ReturnType<typeof arbitrum.deposit<true>>>>().toEqualTypeOf<EvmRawTransaction>();
    expectTypeOf<Awaited<ReturnType<typeof arbitrum.deposit<false>>>>().toEqualTypeOf<Hex>();
    expectTypeOf<Awaited<ReturnType<typeof tron.deposit<true>>>>().toEqualTypeOf<TronRawTransaction>();
    expectTypeOf<Awaited<ReturnType<typeof tron.sendMessage<true>>>>().toEqualTypeOf<TronRawWithdraw>();
    expectTypeOf<Awaited<ReturnType<typeof tron.sendMessage<false>>>>().toEqualTypeOf<string>();
  });
});
