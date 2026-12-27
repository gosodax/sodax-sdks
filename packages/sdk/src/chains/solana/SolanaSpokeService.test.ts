/**
 * Tests for SolanaSpokeService — the single Solana spoke chain.
 *
 * Pattern: mirrors SuiSpokeService.test.ts (single-chain shape). Solana has one chain
 * (`ChainKeys.SOLANA_MAINNET`), so there is no `describe.each` parametrisation and no cross-chain
 * independence section. One `new Sodax()` instance backs every test; `sodax.spoke.solana.connection`
 * methods are spied per-test; `vi.restoreAllMocks` in `afterEach` tears them down.
 *
 * Real config data is used wherever possible — assetManager, connection, native token, bnUSD, rpc
 * URL, and pollingConfig are all sourced from `spokeChainConfig[SOLANA_MAINNET]` rather than fake
 * constants. That catches a class of regressions where a hardcoded value happens to match a test
 * fixture but diverges from production config (wrong vault address, wrong polling interval, etc.).
 * Only user identities (`SRC_ADDR`, `HUB_WALLET`, `DST_ADDR`) and per-test scratch (tx signatures,
 * mock balances) are fabricated.
 *
 * Mocking strategy:
 *   - `sleep` from `utils/sleep.js` is spied to a no-op so `waitForTransactionReceipt` timeout
 *     tests run instantly.
 *   - Solana code runs for real; only network methods on `sodax.spoke.solana.connection` are spied
 *     per-test. Deposits and messages are decoded from the built transaction with `@solana/web3.js`,
 *     and `instructions.test.ts` checks their encoding against Anchor.
 *   - The wallet-balance tests feed real `AccountLayout` buffers from `@solana/spl-token`, so the
 *     decode, the account-size check, and the program-ownership check all execute for real.
 *
 * Section organization:
 *   2.  estimateGas                — simulate happy path + value.err throw branch
 *   3.  deposit                    — native vs SPL, raw vs walletProvider, default data
 *   4.  getDeposit                 — native vault_native vs SPL vault_token branches
 *   4b. getWalletBalance(s)        — the USER's own SOL / SPL holdings, dual-ATA probe, balance map
 *   5.  sendMessage                — raw vs walletProvider, relay-id derivation
 *   7.  waitForTransactionReceipt  — success / failure / timeout / transient-error
 *   8.  static helpers             — getMintTokenProgramId
 */
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { PublicKey, SystemProgram, VersionedTransaction, type AccountInfo } from '@solana/web3.js';
import {
  ACCOUNT_SIZE,
  AccountLayout,
  AccountState,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { keccak256 } from 'viem';
import {
  ChainKeys,
  getIntentRelayChainId,
  spokeChainConfig,
  type Address,
  type Hex,
  type ISolanaWalletProvider,
  type SolanaBase58PublicKey,
  type XToken,
} from '@sodax/types';

import { Sodax } from '../../Sodax.js';
import * as sleepModule from '../../shared/utils/sleep.js';
import { expectOk } from '../../test-utils/result.js';
import { mockSolanaWalletProvider } from '../../test-utils/walletProviders.js';
import { SolanaSpokeService } from './SolanaSpokeService.js';
import { AssetManagerPDA, ConnectionConfigPDA } from './pda/pda.js';
import type { DepositParams, SendMessageParams } from '../../shared/types/spoke-types.js';
import { chains, features } from '../../all.js';

// --- fixtures -------------------------------------------------------------

const sodax = new Sodax({ chains, features });
const solanaSpoke = sodax.spoke.solana;

const SOL = ChainKeys.SOLANA_MAINNET;
const SONIC = ChainKeys.SONIC_MAINNET; // sendMessage destination (hub chain)

// REAL config — every consumer of these values in production reads from the same source.
const solanaConfig = spokeChainConfig[SOL];
const SOL_NATIVE = solanaConfig.nativeToken; // '11111111111111111111111111111111'
const SOL_BNUSD = solanaConfig.bnUSD;
const SOL_ASSET_MGR = solanaConfig.addresses.assetManager;
const SOL_CONNECTION = solanaConfig.addresses.connection;

// Per-user / per-flow scratch — these have no config source.
// SRC_ADDR is a real-looking base58 32-byte pubkey (not the system program).
const SRC_ADDR: SolanaBase58PublicKey = '4Nd1mYz3Xqp2VqJxbA4hPNCQkP9F2VL3v8c2Y3M5XbqL';
const HUB_WALLET: Address = '0x2222222222222222222222222222222222222222';
const DST_ADDR: Address = '0x3333333333333333333333333333333333333333';
const TX_SIG = '5J7XmnPSf2pT8h4QwUQ4yWMUszsBwK9jKnQK4Z3Yj8MhwQ4Zv1k7T3sQqMz7Yj7L3xWnY2KxP9Q2Zz5XbqL';

const ASSET_MGR_PROGRAM_ID = new PublicKey(SOL_ASSET_MGR);
const CONNECTION_PROGRAM_ID = new PublicKey(SOL_CONNECTION);

/** The program call in a built transaction, after the two compute-budget instructions. */
function decodeCall(base64: string): { program: string; keys: string[]; data: Buffer } {
  const { message } = VersionedTransaction.deserialize(Buffer.from(base64, 'base64'));
  const keyAt = (index: number) => message.staticAccountKeys[index]?.toBase58() ?? '';
  expect(message.compiledInstructions).toHaveLength(3);
  const call = message.compiledInstructions[2];
  if (!call) throw new Error('No program call');
  return { program: keyAt(call.programIdIndex), keys: call.accountKeyIndexes.map(keyAt), data: Buffer.from(call.data) };
}

let mockSolanaProvider: ISolanaWalletProvider;
let sleepSpy: MockInstance<typeof sleepModule.sleep>;

// Default blockhash for buildV0Txn — getLatestBlockhash is spied per-test where needed.
const FAKE_BLOCKHASH = 'GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi';

beforeEach(() => {
  vi.clearAllMocks();
  sleepSpy = vi.spyOn(sleepModule, 'sleep').mockResolvedValue(undefined);
  mockSolanaProvider = mockSolanaWalletProvider();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// =========================================================================
// 2. estimateGas — simulate happy path + value.err throw branch
// =========================================================================

describe('SolanaSpokeService.estimateGas', () => {
  // Build a real serialized versioned tx so `VersionedTransaction.deserialize(bytes)` succeeds
  // locally. The internal contents are irrelevant — we only need the deserialise call to round-trip.
  const buildSerializedTx = async (): Promise<string> => {
    const blockhashSpy = vi
      .spyOn(solanaSpoke.connection, 'getLatestBlockhash')
      .mockResolvedValueOnce({ blockhash: FAKE_BLOCKHASH, lastValidBlockHeight: 0 });
    const tx = await solanaSpoke.buildV0Txn(SRC_ADDR, []);
    blockhashSpy.mockRestore();
    return Buffer.from(tx).toString('base64');
  };

  it('returns unitsConsumed from a successful simulateTransaction', async () => {
    const data = await buildSerializedTx();
    const simulateSpy = vi.spyOn(solanaSpoke.connection, 'simulateTransaction').mockResolvedValueOnce({
      context: { slot: 1 },
      value: { err: null, logs: [], unitsConsumed: 12_345, accounts: null, returnData: null },
    });

    const result = await solanaSpoke.estimateGas({
      chainKey: SOL,
      tx: { from: SRC_ADDR, to: SOL_ASSET_MGR, value: 0n, data },
    });

    expect(result).toBe(12_345);
    expect(simulateSpy).toHaveBeenCalledTimes(1);
  });

  it('throws with JSON-encoded error when simulateTransaction returns value.err', async () => {
    const data = await buildSerializedTx();
    const simErr = { InstructionError: [0, 'Custom'] };
    vi.spyOn(solanaSpoke.connection, 'simulateTransaction').mockResolvedValueOnce({
      context: { slot: 1 },
      value: { err: simErr, logs: [], unitsConsumed: 0, accounts: null, returnData: null },
    });

    await expect(
      solanaSpoke.estimateGas({
        chainKey: SOL,
        tx: { from: SRC_ADDR, to: SOL_ASSET_MGR, value: 0n, data },
      }),
    ).rejects.toThrow(`Failed to simulate transaction: ${JSON.stringify(simErr, null, 2)}`);
  });
});

// =========================================================================
// 3. deposit — native vs SPL, raw vs walletProvider, default data
// =========================================================================

describe('SolanaSpokeService.deposit', () => {
  const depositParams = <Raw extends boolean>(
    overrides: Partial<DepositParams<typeof SOL, Raw>>,
  ): DepositParams<typeof SOL, Raw> =>
    ({
      srcAddress: SRC_ADDR,
      srcChainKey: SOL,
      to: HUB_WALLET,
      token: SOL_BNUSD,
      amount: 1_000n,
      data: '0x' as Hex,
      raw: false,
      walletProvider: mockSolanaProvider,
      ...overrides,
    }) as DepositParams<typeof SOL, Raw>;

  it('native (SOL) raw path builds asset-manager transfer with native vault accounts and a base64 v0 tx', async () => {
    vi.spyOn(solanaSpoke.connection, 'getLatestBlockhash').mockResolvedValueOnce({
      blockhash: FAKE_BLOCKHASH,
      lastValidBlockHeight: 0,
    });

    const result = await solanaSpoke.deposit(depositParams<true>({ token: SOL_NATIVE, raw: true }));

    expect(result.from).toBe(SRC_ADDR);
    expect(result.to).toBe(ASSET_MGR_PROGRAM_ID.toBase58());
    expect(result.value).toBe(1_000n);

    const { program, keys, data } = decodeCall(result.data);
    expect(program).toBe(SOL_ASSET_MGR);
    expect(keys).toEqual([
      SRC_ADDR,
      SystemProgram.programId.toBase58(),
      AssetManagerPDA.config(ASSET_MGR_PROGRAM_ID).pda.toBase58(),
      AssetManagerPDA.vault_native(ASSET_MGR_PROGRAM_ID).pda.toBase58(),
      SOL_ASSET_MGR, // no token vault
      SOL_ASSET_MGR, // no token account
      AssetManagerPDA.authority(ASSET_MGR_PROGRAM_ID).pda.toBase58(),
      SOL_ASSET_MGR, // no mint
      SOL_CONNECTION,
      TOKEN_PROGRAM_ID.toBase58(),
      ConnectionConfigPDA.config(CONNECTION_PROGRAM_ID).pda.toBase58(),
    ]);
    // 8-byte tag, u64 amount, then the recipient and the 32-byte keccak hash of the data, each length-prefixed.
    expect(data.readBigUInt64LE(8)).toBe(1_000n);
    expect(data.subarray(20, 40).toString('hex')).toBe(HUB_WALLET.slice(2));
    expect(data.subarray(44).toString('hex')).toBe(keccak256('0x').slice(2));
  });

  it('reads nothing from the chain but the blockhash, and the mint of a token', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const { id, method }: { id: string; method: string } = JSON.parse(String(init?.body));
      const value = method === 'getLatestBlockhash' ? { blockhash: FAKE_BLOCKHASH, lastValidBlockHeight: 0 } : null;
      return Response.json({ jsonrpc: '2.0', id, result: { context: { slot: 1 }, value } });
    });
    const methods = () => fetchSpy.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).method);
    // Uses its own instance so `fetch` is read after the spy is in place.
    const { spoke } = new Sodax({ chains, features });

    await spoke.solana.deposit(depositParams<true>({ token: SOL_NATIVE, raw: true }));
    expect(methods()).toEqual(['getLatestBlockhash']);

    fetchSpy.mockClear();
    await spoke.solana.deposit(depositParams<true>({ token: SOL_BNUSD, raw: true }));
    expect(methods()).toEqual(['getAccountInfo', 'getLatestBlockhash']);
  });

  it('SPL path resolves a Token-2022 mint and threads it into the ATA + tokenProgram', async () => {
    vi.spyOn(solanaSpoke.connection, 'getLatestBlockhash').mockResolvedValueOnce({
      blockhash: FAKE_BLOCKHASH,
      lastValidBlockHeight: 0,
    });
    // A Token-2022 mint (e.g. xStock tokens like CRCLx) is owned by the Token-2022 program.
    vi.spyOn(solanaSpoke.connection, 'getAccountInfo').mockResolvedValueOnce({
      owner: TOKEN_2022_PROGRAM_ID,
    } as never);

    const { data } = await solanaSpoke.deposit(depositParams<true>({ token: SOL_BNUSD, raw: true }));

    const { keys } = decodeCall(data);
    // The mint's program must flip both the tokenProgram account and the ATA derivation.
    expect(keys[9]).toBe(TOKEN_2022_PROGRAM_ID.toBase58());
    expect(keys[5]).toBe(
      await SolanaSpokeService.getAssociatedTokenAddress(SOL_BNUSD, SRC_ADDR, TOKEN_2022_PROGRAM_ID),
    );
    // The legacy-derived ATA differs, proving the program id actually changes the address.
    expect(keys[5]).not.toBe(await SolanaSpokeService.getAssociatedTokenAddress(SOL_BNUSD, SRC_ADDR, TOKEN_PROGRAM_ID));
    expect(keys[7]).toBe(SOL_BNUSD);
    expect(keys[4]).toBe(AssetManagerPDA.vault_token(ASSET_MGR_PROGRAM_ID, new PublicKey(SOL_BNUSD)).pda.toBase58());
  });

  it('raw=false delegates to walletProvider.buildV0Txn and walletProvider.sendTransaction', async () => {
    const signedTx = new Uint8Array([1, 2, 3]);
    vi.mocked(mockSolanaProvider.buildV0Txn).mockResolvedValueOnce(signedTx);
    vi.mocked(mockSolanaProvider.sendTransaction).mockResolvedValueOnce(TX_SIG);

    const result = await solanaSpoke.deposit(
      depositParams<false>({ token: SOL_NATIVE, raw: false, walletProvider: mockSolanaProvider }),
    );

    expect(result).toBe(TX_SIG);
    expect(mockSolanaProvider.buildV0Txn).toHaveBeenCalledTimes(1);
    expect(mockSolanaProvider.sendTransaction).toHaveBeenCalledWith(signedTx);
  });
});

// =========================================================================
// 4. getDeposit — native vault_native PDA vs SPL vault_token PDA
// =========================================================================

describe('SolanaSpokeService.getDeposit', () => {
  it('native (SOL) reads vault_native PDA via Connection.getBalance', async () => {
    const expectedPda = AssetManagerPDA.vault_native(ASSET_MGR_PROGRAM_ID).pda;
    const getBalanceSpy = vi.spyOn(solanaSpoke.connection, 'getBalance').mockResolvedValueOnce(987_654);

    const result = await solanaSpoke.getDeposit({
      srcChainKey: SOL,
      srcAddress: SRC_ADDR,
      token: SOL_NATIVE,
    });

    expect(result).toBe(987_654n);
    const passedKey = getBalanceSpy.mock.calls[0]?.[0] as PublicKey;
    expect(passedKey.toBase58()).toBe(expectedPda.toBase58());
  });

  it('SPL reads vault_token PDA via Connection.getTokenAccountBalance', async () => {
    const expectedPda = AssetManagerPDA.vault_token(ASSET_MGR_PROGRAM_ID, new PublicKey(SOL_BNUSD)).pda;
    const getTokenSpy = vi.spyOn(solanaSpoke.connection, 'getTokenAccountBalance').mockResolvedValueOnce({
      context: { slot: 1 },
      value: { amount: '4321', decimals: 9, uiAmount: 4.321, uiAmountString: '4.321' },
    });

    const result = await solanaSpoke.getDeposit({
      srcChainKey: SOL,
      srcAddress: SRC_ADDR,
      token: SOL_BNUSD,
    });

    expect(result).toBe(4_321n);
    const passedKey = getTokenSpy.mock.calls[0]?.[0] as PublicKey;
    expect(passedKey.toBase58()).toBe(expectedPda.toBase58());
  });
});

// =========================================================================
// 4b. getWalletBalance / getWalletBalances — the USER's own holdings
// =========================================================================

describe('SolanaSpokeService.getWalletBalance / getWalletBalances', () => {
  // Real config tokens. A synthesised mint would exist in no token list, so nothing it proves
  // carries over to what production actually passes here.
  const SOL_TOKEN: XToken = solanaConfig.supportedTokens.SOL;
  const BNUSD_TOKEN: XToken = solanaConfig.supportedTokens.bnUSD;
  // CRCLx is an xStock mint, i.e. one owned by the Token-2022 program rather than legacy SPL.
  const CRCLX_TOKEN: XToken = solanaConfig.supportedTokens.CRCLx;

  const OWNER = new PublicKey(SRC_ADDR);
  const ataFor = (token: XToken, programId: PublicKey): PublicKey =>
    getAssociatedTokenAddressSync(new PublicKey(token.address), OWNER, true, programId);

  // A genuine SPL account buffer, so the production `unpackAccount` performs its real decode plus
  // its account-size and program-ownership checks instead of being mocked away.
  const tokenAccountInfo = (token: XToken, programId: PublicKey, amount: bigint): AccountInfo<Buffer> => {
    const data = Buffer.alloc(ACCOUNT_SIZE);
    AccountLayout.encode(
      {
        mint: new PublicKey(token.address),
        owner: OWNER,
        amount,
        delegateOption: 0,
        delegate: PublicKey.default,
        state: AccountState.Initialized,
        isNativeOption: 0,
        isNative: 0n,
        delegatedAmount: 0n,
        closeAuthorityOption: 0,
        closeAuthority: PublicKey.default,
      },
      data,
    );
    return { data, executable: false, lamports: 2_039_280, owner: programId, rentEpoch: 0 };
  };

  // A plain system-owned account — not a token account of either program.
  const systemAccountInfo = (): AccountInfo<Buffer> => ({
    data: Buffer.alloc(0),
    executable: false,
    lamports: 890_880,
    owner: SystemProgram.programId,
    rentEpoch: 0,
  });

  it('reads native SOL from the USER address, not the asset-manager native vault', async () => {
    const getBalanceSpy = vi.spyOn(solanaSpoke.connection, 'getBalance').mockResolvedValueOnce(2_500_000_000);

    const result = await solanaSpoke.getWalletBalance({
      srcChainKey: SOL,
      srcAddress: SRC_ADDR,
      token: SOL_TOKEN,
    });

    expect(result).toBe(2_500_000_000n);
    const holder = getBalanceSpy.mock.calls[0]?.[0] as PublicKey;
    // The holder is the user — getDeposit reads vault_native at the very same RPC method.
    expect(holder.toBase58()).toBe(SRC_ADDR);
    expect(holder.toBase58()).not.toBe(AssetManagerPDA.vault_native(ASSET_MGR_PROGRAM_ID).pda.toBase58());
  });

  it('probes both candidate ATAs of the USER in a single round trip and returns the legacy one', async () => {
    const legacyAta = ataFor(BNUSD_TOKEN, TOKEN_PROGRAM_ID);
    const token2022Ata = ataFor(BNUSD_TOKEN, TOKEN_2022_PROGRAM_ID);
    const spy = vi
      .spyOn(solanaSpoke.connection, 'getMultipleAccountsInfo')
      .mockResolvedValueOnce([tokenAccountInfo(BNUSD_TOKEN, TOKEN_PROGRAM_ID, 6_100n), null]);

    const result = await solanaSpoke.getWalletBalance({
      srcChainKey: SOL,
      srcAddress: SRC_ADDR,
      token: BNUSD_TOKEN,
    });

    expect(result).toBe(6_100n);
    expect(spy).toHaveBeenCalledTimes(1);
    const probed = spy.mock.calls[0]?.[0].map(key => key.toBase58());
    expect(probed).toEqual([legacyAta.toBase58(), token2022Ata.toBase58()]);
    // The ATAs belong to the user; getDeposit reads the asset manager's vault_token PDA instead.
    expect(probed).not.toContain(
      AssetManagerPDA.vault_token(ASSET_MGR_PROGRAM_ID, new PublicKey(BNUSD_TOKEN.address)).pda.toBase58(),
    );
  });

  it('falls back to the Token-2022 ATA, skipping a non-token account at the legacy candidate', async () => {
    vi.spyOn(solanaSpoke.connection, 'getMultipleAccountsInfo').mockResolvedValueOnce([
      systemAccountInfo(),
      tokenAccountInfo(CRCLX_TOKEN, TOKEN_2022_PROGRAM_ID, 780n),
    ]);

    const result = await solanaSpoke.getWalletBalance({
      srcChainKey: SOL,
      srcAddress: SRC_ADDR,
      token: CRCLX_TOKEN,
    });

    // Probing only the legacy program would report an xStock holder as empty; the stray account
    // must be skipped, not throw and not contribute to the sum.
    expect(result).toBe(780n);
    expect(ataFor(CRCLX_TOKEN, TOKEN_2022_PROGRAM_ID).toBase58()).not.toBe(
      ataFor(CRCLX_TOKEN, TOKEN_PROGRAM_ID).toBase58(),
    );
  });

  it('getWalletBalances reports each token as a plain balance keyed by address', async () => {
    vi.spyOn(solanaSpoke.connection, 'getBalance').mockResolvedValueOnce(7_000_000);
    vi.spyOn(solanaSpoke.connection, 'getMultipleAccountsInfo').mockResolvedValueOnce([
      tokenAccountInfo(BNUSD_TOKEN, TOKEN_PROGRAM_ID, 4_200n),
      null,
    ]);

    const result = await solanaSpoke.getWalletBalances({
      srcChainKey: SOL,
      srcAddress: SRC_ADDR,
      tokens: [SOL_TOKEN, BNUSD_TOKEN],
    });

    expect(result).toEqual({
      [SOL_TOKEN.address]: 7_000_000n,
      [BNUSD_TOKEN.address]: 4_200n,
    });
  });
});

// =========================================================================
// 5. sendMessage — raw vs walletProvider, relay-id derivation
// =========================================================================

describe('SolanaSpokeService.sendMessage', () => {
  const sendMessageParams = <Raw extends boolean>(
    overrides: Partial<SendMessageParams<typeof SOL, Raw>>,
  ): SendMessageParams<typeof SOL, Raw> =>
    ({
      srcAddress: SRC_ADDR,
      srcChainKey: SOL,
      dstChainKey: SONIC,
      dstAddress: DST_ADDR,
      payload: '0xdeadbeef' as Hex,
      raw: false,
      walletProvider: mockSolanaProvider,
      ...overrides,
    }) as SendMessageParams<typeof SOL, Raw>;

  it('raw=true returns rawTx to connection.programId with value 0n, sending to the dstChainKey relay id', async () => {
    vi.spyOn(solanaSpoke.connection, 'getLatestBlockhash').mockResolvedValueOnce({
      blockhash: FAKE_BLOCKHASH,
      lastValidBlockHeight: 0,
    });

    const result = await solanaSpoke.sendMessage(sendMessageParams<true>({ raw: true }));

    expect(result.from).toBe(SRC_ADDR);
    expect(result.to).toBe(CONNECTION_PROGRAM_ID.toBase58());
    expect(result.value).toBe(0n);

    const { program, keys, data } = decodeCall(result.data);
    expect(program).toBe(SOL_CONNECTION);
    expect(keys).toEqual([
      SRC_ADDR,
      SOL_CONNECTION, // no calling program
      SystemProgram.programId.toBase58(),
      ConnectionConfigPDA.config(CONNECTION_PROGRAM_ID).pda.toBase58(),
    ]);
    expect(getIntentRelayChainId(SONIC)).toBe(146n);
    expect(data.readBigUInt64LE(8)).toBe(146n);
    expect(data.subarray(28, 48).toString('hex')).toBe(DST_ADDR.slice(2));
    expect(data.subarray(52).toString('hex')).toBe(keccak256('0xdeadbeef').slice(2));
  });

  it('raw=false delegates to walletProvider.buildV0Txn and walletProvider.sendTransaction', async () => {
    const signedTx = new Uint8Array([9, 9, 9]);
    vi.mocked(mockSolanaProvider.buildV0Txn).mockResolvedValueOnce(signedTx);
    vi.mocked(mockSolanaProvider.sendTransaction).mockResolvedValueOnce(TX_SIG);

    const result = await solanaSpoke.sendMessage(
      sendMessageParams<false>({ raw: false, walletProvider: mockSolanaProvider }),
    );

    expect(result).toBe(TX_SIG);
    expect(mockSolanaProvider.buildV0Txn).toHaveBeenCalledTimes(1);
    expect(mockSolanaProvider.sendTransaction).toHaveBeenCalledWith(signedTx);
  });
});

// =========================================================================
// 7. waitForTransactionReceipt — every result branch + polling defaults
// =========================================================================

describe('SolanaSpokeService.waitForTransactionReceipt', () => {
  it('returns status:failure when getTransaction resolves with meta.err set', async () => {
    const txErr = { InstructionError: [0, 'Custom'] };
    vi.spyOn(solanaSpoke.connection, 'getTransaction').mockResolvedValueOnce({
      slot: 1,
      transaction: {},
      meta: { err: txErr },
    } as never);

    const result = await solanaSpoke.waitForTransactionReceipt({ chainKey: SOL, txHash: TX_SIG });

    const value = expectOk(result);
    if (value.status !== 'failure') throw new Error('expected failure');
    expect(value.error).toBeInstanceOf(Error);
    expect(value.error.message).toBe(JSON.stringify(txErr));
  });

  it('returns status:timeout when getTransaction returns null until the deadline expires', async () => {
    vi.spyOn(solanaSpoke.connection, 'getTransaction').mockResolvedValue(null);

    const result = await solanaSpoke.waitForTransactionReceipt({
      chainKey: SOL,
      txHash: TX_SIG,
      maxTimeoutMs: 1, // exits the while-loop after one iteration since sleep is mocked
    });

    const value = expectOk(result);
    expect(value.status).toBe('timeout');
    if (value.status !== 'timeout') return;
    expect(value.error.message).toContain(`Timed out after 1ms waiting for confirmation for ${TX_SIG}`);
  });

  it('keeps polling after a transient getTransaction rejection and resolves on the next poll', async () => {
    const fakeReceipt = { slot: 2, transaction: {}, meta: { err: null }, blockTime: 0 } as never;
    const getTxSpy = vi
      .spyOn(solanaSpoke.connection, 'getTransaction')
      .mockRejectedValueOnce(new Error('temporary RPC outage'))
      .mockResolvedValueOnce(fakeReceipt);

    const result = await solanaSpoke.waitForTransactionReceipt({ chainKey: SOL, txHash: TX_SIG });

    const value = expectOk(result);
    expect(value.status === 'success' && value.receipt).toBe(fakeReceipt);
    expect(getTxSpy).toHaveBeenCalledTimes(2);
    // sleep must have been invoked between the failed and successful polls.
    expect(sleepSpy).toHaveBeenCalled();
  });
});

// =========================================================================
// 8. static helpers
// =========================================================================

describe('SolanaSpokeService static helpers', () => {
  it('getMintTokenProgramId resolves the mint owner program, defaulting to legacy', async () => {
    const conn = solanaSpoke.connection;
    const mint = new PublicKey(SOL_BNUSD);

    vi.spyOn(conn, 'getAccountInfo').mockResolvedValueOnce({ owner: TOKEN_2022_PROGRAM_ID } as never);
    expect((await SolanaSpokeService.getMintTokenProgramId(conn, mint)).toBase58()).toBe(
      TOKEN_2022_PROGRAM_ID.toBase58(),
    );

    vi.spyOn(conn, 'getAccountInfo').mockResolvedValueOnce({ owner: TOKEN_PROGRAM_ID } as never);
    expect((await SolanaSpokeService.getMintTokenProgramId(conn, mint)).toBase58()).toBe(TOKEN_PROGRAM_ID.toBase58());

    // Unreadable mint account → fall back to the legacy program.
    vi.spyOn(conn, 'getAccountInfo').mockResolvedValueOnce(null);
    expect((await SolanaSpokeService.getMintTokenProgramId(conn, mint)).toBase58()).toBe(TOKEN_PROGRAM_ID.toBase58());
  });
});
