/**
 * The 2017 TetherToken lineage needs the allowance reset mined before the second approve; sending it early produces a
 * revert the user pays for.
 */
import { decodeFunctionData, fromRlp, parseAbi } from 'viem';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChainKeys,
  spokeChainConfig,
  type Address,
  type EvmRawTransactionReceipt,
  type Hex,
  type SpokeChainKey,
  type XToken,
} from '@sodax/types';
import { Sodax } from '../../../Sodax.js';
import { Erc20Service } from '../erc-20/Erc20Service.js';
import type { WalletBalanceMap } from './balance-utils.js';
import { encodeRecipient } from '../../utils/shared-utils.js';
import { invariant } from '../../utils/tiny-invariant.js';
import { isSodaxError } from '../../../errors/SodaxError.js';
import { mockBitcoinWalletProvider, mockEvmWalletProvider } from '../../../test-utils/walletProviders.js';
import * as xrpDestination from '../../../delivery/xrp-destination.js';
import * as hederaDestination from '../../../delivery/hedera.js';
import * as stellarDestination from '../../../delivery/stellar-destination.js';
import * as nearStorage from '../../../delivery/near-storage.js';
import { chains, features } from '../../../all.js';

const sodax = new Sodax({ chains, features });
const spoke = sodax.spoke;

afterEach(() => {
  vi.restoreAllMocks();
});

const ARBITRUM = '0xa4b1.arbitrum' satisfies SpokeChainKey;
const TOKEN = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9' as Address;
const OWNER = '0x1111111111111111111111111111111111111111' as Address;
const SPENDER = '0x2222222222222222222222222222222222222222' as Address;
const AMOUNT = 1_000n;

const RESET_HASH = '0xaaaa000000000000000000000000000000000000000000000000000000000001' as Hex;
const APPROVE_HASH = '0xbbbb000000000000000000000000000000000000000000000000000000000002' as Hex;

const walletProvider = mockEvmWalletProvider();

const approveInput = {
  srcChainKey: ARBITRUM,
  token: TOKEN,
  amount: AMOUNT,
  owner: OWNER,
  spender: SPENDER,
} as const;

/** The chain's receipt wait never throws — it reports the outcome in `value.status`. */
function receipt(status: 'success' | 'failure' | 'timeout') {
  return status === 'success'
    ? { ok: true as const, value: { status, receipt: {} as EvmRawTransactionReceipt } }
    : { ok: true as const, value: { status, error: new Error(status) } };
}

// Test files are outside `checkTs` (tsconfig excludes `**/*.test.ts`), so the plan shape is spelled
// out here: `resetAmount` present means the token needs its stale allowance zeroed first.
const stubPlan = (plan: { resetAmount?: bigint; approveAmount: bigint }, reason = 'reset-required') =>
  vi.spyOn(Erc20Service, 'planApproval').mockResolvedValue({
    ...plan,
    reason: reason as Awaited<ReturnType<typeof Erc20Service.planApproval>>['reason'],
  });

describe('SpokeService.approve — sequential plan execution', () => {
  it('zeroes the allowance, waits for it, then approves and returns the last hash', async () => {
    stubPlan({ resetAmount: 0n, approveAmount: AMOUNT });
    const approve = vi
      .spyOn(Erc20Service, 'approve')
      .mockResolvedValueOnce(RESET_HASH)
      .mockResolvedValueOnce(APPROVE_HASH);
    const wait = vi.spyOn(sodax.spoke.evm, 'waitForTransactionReceipt').mockResolvedValue(receipt('success'));

    const result = await sodax.spoke.approve({ ...approveInput, raw: false, walletProvider });

    expect(result).toEqual({ ok: true, value: APPROVE_HASH });
    expect(approve).toHaveBeenCalledTimes(2);
    expect(approve.mock.calls[0]?.[0]).toMatchObject({ amount: 0n, spender: SPENDER, from: OWNER });
    expect(approve.mock.calls[1]?.[0]).toMatchObject({ amount: AMOUNT });
    // The reset has to be on-chain before the second approve is even valid.
    expect(wait).toHaveBeenCalledTimes(1);
    expect(wait).toHaveBeenCalledWith(expect.objectContaining({ txHash: RESET_HASH, chainKey: ARBITRUM }));
  });

  it('does not send the second approve when the reset ends in failure or timeout', async () => {
    stubPlan({ resetAmount: 0n, approveAmount: AMOUNT });
    for (const status of ['failure', 'timeout'] as const) {
      const approve = vi.spyOn(Erc20Service, 'approve').mockResolvedValueOnce(RESET_HASH);
      vi.spyOn(sodax.spoke.evm, 'waitForTransactionReceipt').mockResolvedValue(receipt(status));

      const result = await sodax.spoke.approve({ ...approveInput, raw: false, walletProvider });

      expect(result.ok, status).toBe(false);
      expect(approve, status).toHaveBeenCalledTimes(1);
      if (!result.ok) {
        // The message has to name the hash and say a retry is cheap: once the reset lands the next
        // plan is a single transaction, so the flow self-heals.
        expect(String((result.error as Error).message), status).toContain(RESET_HASH);
      }
      approve.mockRestore();
    }
  });

  it('sends one transaction and never waits when no reset is needed', async () => {
    stubPlan({ approveAmount: AMOUNT }, 'zero-allowance');
    const approve = vi.spyOn(Erc20Service, 'approve').mockResolvedValueOnce(APPROVE_HASH);
    const wait = vi.spyOn(sodax.spoke.evm, 'waitForTransactionReceipt');

    const result = await sodax.spoke.approve({ ...approveInput, raw: false, walletProvider });

    expect(result).toEqual({ ok: true, value: APPROVE_HASH });
    expect(approve).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });

  it('leaves the unsigned path alone — one transaction, no planning', async () => {
    const plan = vi.spyOn(Erc20Service, 'planApproval');
    const rawTx = { from: OWNER, to: TOKEN, value: 0n, data: '0x' as Hex };
    vi.spyOn(Erc20Service, 'approve').mockResolvedValueOnce(rawTx);

    const result = await sodax.spoke.approve({ ...approveInput, raw: true });

    expect(result).toEqual({ ok: true, value: rawTx });
    expect(plan).not.toHaveBeenCalled();
  });
});

describe('the hub approval answer, asked without a spender', () => {
  it('grants the native token, which needs no allowance, and refuses another token without a read', async () => {
    const { approval } = spoke.ask(ChainKeys.SONIC_MAINNET);
    invariant(approval, 'the hub answers approval');
    const read = vi.spyOn(Erc20Service, 'getAllowance');
    const request = { chainKey: ChainKeys.SONIC_MAINNET, amount: AMOUNT, owner: OWNER };

    const native = await approval.isGranted({
      ...request,
      token: spokeChainConfig[ChainKeys.SONIC_MAINNET].nativeToken,
    });
    const other = await approval.isGranted({ ...request, token: TOKEN });

    expect(native).toEqual({ ok: true, value: true });
    expect(other.ok).toBe(false);
    expect(String(!other.ok && other.error)).toContain('A grant on sonic names its spender');
    expect(read).not.toHaveBeenCalled();
  });
});

describe('SpokeService.buildApproveTxs', () => {
  it('names the reset separately from the approve when the token needs one, and omits it otherwise', async () => {
    const plan = stubPlan({ resetAmount: 0n, approveAmount: AMOUNT });
    const resetTx = { from: OWNER, to: TOKEN, value: 0n, data: '0xreset' as Hex };
    const approveTx = { from: OWNER, to: TOKEN, value: 0n, data: '0xapprove' as Hex };
    vi.spyOn(Erc20Service, 'approve')
      .mockResolvedValueOnce(resetTx)
      .mockResolvedValueOnce(approveTx)
      .mockResolvedValueOnce(approveTx);

    expect(await sodax.spoke.buildApproveTxs({ ...approveInput, raw: true })).toEqual({
      ok: true,
      value: { resetTx, approveTx },
    });

    plan.mockResolvedValue({ approveAmount: AMOUNT, reason: 'zero-allowance' });
    expect(await sodax.spoke.buildApproveTxs({ ...approveInput, raw: true })).toEqual({
      ok: true,
      value: { approveTx },
    });
  });

  it('returns the Stellar trustline as the approve, with no reset, forcing raw', async () => {
    const plan = vi.spyOn(Erc20Service, 'planApproval');
    const trustlineTx = { unsignedTx: 'AAAA...' };
    const requestTrustline = vi.spyOn(sodax.spoke.stellar, 'requestTrustline').mockResolvedValue(trustlineTx as never);

    const result = await sodax.spoke.buildApproveTxs({
      srcChainKey: 'stellar' satisfies SpokeChainKey,
      token: 'CBIELTK6...' as unknown as Address,
      amount: AMOUNT,
      owner: 'GBIELTK6...' as unknown as Address,
      raw: true,
    });

    // Stellar approves by adding a trustline, which is always one transaction — the ERC-20 planner
    // must not run for it.
    expect(result).toEqual({ ok: true, value: { approveTx: trustlineTx } });
    expect(requestTrustline).toHaveBeenCalledTimes(1);
    expect(plan).not.toHaveBeenCalled();

    // A JavaScript caller can pass this; honouring it would make a "build" method sign and broadcast a real
    // transaction.
    await sodax.spoke.buildApproveTxs({
      srcChainKey: 'stellar' satisfies SpokeChainKey,
      token: 'CBIELTK6...' as unknown as Address,
      amount: AMOUNT,
      owner: 'GBIELTK6...' as unknown as Address,
      raw: false,
      walletProvider: {},
    } as never);

    expect(requestTrustline).toHaveBeenLastCalledWith(expect.objectContaining({ raw: true }));
  });
});

const ARB = ChainKeys.ARBITRUM_MAINNET;
const SRC: Address = '0x1111111111111111111111111111111111111111';

const xtoken = (address: Address): XToken => ({
  symbol: 'TKN',
  name: 'TKN',
  decimals: 18,
  address,
  chainKey: ARB,
  hubAsset: address,
  vault: address,
});

/** First real token of a chain, so the router's `token.chainKey === srcChainKey` guard passes. */
const firstToken = (chainKey: keyof typeof spokeChainConfig): XToken => {
  const token = Object.values(spokeChainConfig[chainKey].supportedTokens)[0];
  if (!token) throw new Error(`no supported tokens configured for ${chainKey}`);
  return token;
};

/** Every spy is stubbed, because an un-stubbed one calls through and opens a real RPC connection. */
const stub = <S extends { getWalletBalance: unknown; getWalletBalances: unknown }>(service: S) =>
  [
    vi.spyOn(service as { getWalletBalance: () => Promise<bigint> }, 'getWalletBalance').mockResolvedValue(0n),
    vi
      .spyOn(service as { getWalletBalances: () => Promise<WalletBalanceMap> }, 'getWalletBalances')
      .mockResolvedValue({}),
  ] as const;

const spyEveryService = () => ({
  evm: stub(spoke.evm),
  sonic: stub(spoke.sonic),
  injective: stub(spoke.injective),
  sui: stub(spoke.sui),
  solana: stub(spoke.solana),
  stellar: stub(spoke.stellar),
  bitcoin: stub(spoke.bitcoin),
  near: stub(spoke.near),
  stacks: stub(spoke.stacks),
});

type ServiceName = keyof ReturnType<typeof spyEveryService>;

// Some families declare `Hex` although their real addresses are not 0x-prefixed; harmless here because the service is
// spied.
const ROUTES: readonly {
  service: ServiceName;
  callOne: () => Promise<unknown>;
  callMany: () => Promise<unknown>;
}[] = [
  {
    // Sonic is also an EVM chain, so the hub short-circuit must win over the EVM arm.
    service: 'sonic',
    callOne: () =>
      spoke.getWalletBalance({
        srcChainKey: ChainKeys.SONIC_MAINNET,
        srcAddress: SRC,
        token: firstToken(ChainKeys.SONIC_MAINNET),
      }),
    callMany: () =>
      spoke.getWalletBalances({
        srcChainKey: ChainKeys.SONIC_MAINNET,
        srcAddress: SRC,
        tokens: [firstToken(ChainKeys.SONIC_MAINNET)],
      }),
  },
  {
    service: 'evm',
    callOne: () => spoke.getWalletBalance({ srcChainKey: ARB, srcAddress: SRC, token: firstToken(ARB) }),
    callMany: () => spoke.getWalletBalances({ srcChainKey: ARB, srcAddress: SRC, tokens: [firstToken(ARB)] }),
  },
  {
    service: 'injective',
    callOne: () =>
      spoke.getWalletBalance({
        srcChainKey: ChainKeys.INJECTIVE_MAINNET,
        srcAddress: 'inj1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq',
        token: firstToken(ChainKeys.INJECTIVE_MAINNET),
      }),
    callMany: () =>
      spoke.getWalletBalances({
        srcChainKey: ChainKeys.INJECTIVE_MAINNET,
        srcAddress: 'inj1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq',
        tokens: [firstToken(ChainKeys.INJECTIVE_MAINNET)],
      }),
  },
  {
    service: 'stellar',
    callOne: () =>
      spoke.getWalletBalance({
        srcChainKey: ChainKeys.STELLAR_MAINNET,
        srcAddress: SRC as Hex,
        token: firstToken(ChainKeys.STELLAR_MAINNET),
      }),
    callMany: () =>
      spoke.getWalletBalances({
        srcChainKey: ChainKeys.STELLAR_MAINNET,
        srcAddress: SRC as Hex,
        tokens: [firstToken(ChainKeys.STELLAR_MAINNET)],
      }),
  },
  {
    service: 'sui',
    callOne: () =>
      spoke.getWalletBalance({
        srcChainKey: ChainKeys.SUI_MAINNET,
        srcAddress: SRC as Hex,
        token: firstToken(ChainKeys.SUI_MAINNET),
      }),
    callMany: () =>
      spoke.getWalletBalances({
        srcChainKey: ChainKeys.SUI_MAINNET,
        srcAddress: SRC as Hex,
        tokens: [firstToken(ChainKeys.SUI_MAINNET)],
      }),
  },
  {
    service: 'solana',
    callOne: () =>
      spoke.getWalletBalance({
        srcChainKey: ChainKeys.SOLANA_MAINNET,
        srcAddress: SRC as Hex,
        token: firstToken(ChainKeys.SOLANA_MAINNET),
      }),
    callMany: () =>
      spoke.getWalletBalances({
        srcChainKey: ChainKeys.SOLANA_MAINNET,
        srcAddress: SRC as Hex,
        tokens: [firstToken(ChainKeys.SOLANA_MAINNET)],
      }),
  },
  {
    service: 'stacks',
    callOne: () =>
      spoke.getWalletBalance({
        srcChainKey: ChainKeys.STACKS_MAINNET,
        srcAddress: 'SP000000000000000000002Q6VF78',
        token: firstToken(ChainKeys.STACKS_MAINNET),
      }),
    callMany: () =>
      spoke.getWalletBalances({
        srcChainKey: ChainKeys.STACKS_MAINNET,
        srcAddress: 'SP000000000000000000002Q6VF78',
        tokens: [firstToken(ChainKeys.STACKS_MAINNET)],
      }),
  },
  {
    service: 'bitcoin',
    callOne: () =>
      spoke.getWalletBalance({
        srcChainKey: ChainKeys.BITCOIN_MPC_MAINNET,
        srcAddress: 'bc1q5q3xczsl9zlt0gjys5khjknfp40zfdmkme9ene',
        token: firstToken(ChainKeys.BITCOIN_MPC_MAINNET),
      }),
    callMany: () =>
      spoke.getWalletBalances({
        srcChainKey: ChainKeys.BITCOIN_MPC_MAINNET,
        srcAddress: 'bc1q5q3xczsl9zlt0gjys5khjknfp40zfdmkme9ene',
        tokens: [firstToken(ChainKeys.BITCOIN_MPC_MAINNET)],
      }),
  },
  {
    service: 'near',
    callOne: () =>
      spoke.getWalletBalance({
        srcChainKey: ChainKeys.NEAR_MAINNET,
        srcAddress: SRC,
        token: firstToken(ChainKeys.NEAR_MAINNET),
      }),
    callMany: () =>
      spoke.getWalletBalances({
        srcChainKey: ChainKeys.NEAR_MAINNET,
        srcAddress: SRC,
        tokens: [firstToken(ChainKeys.NEAR_MAINNET)],
      }),
  },
];

describe.each(ROUTES)('SpokeService balance router → spoke.$service', ({ service, callOne, callMany }) => {
  it('getWalletBalance and getWalletBalances each dispatch to that service and no other', async () => {
    const spies = spyEveryService();

    await callOne();
    await callMany();

    for (const [name, [one, many]] of Object.entries(spies) as [ServiceName, (typeof spies)[ServiceName]][]) {
      expect(one, `spoke.${name}.getWalletBalance`).toHaveBeenCalledTimes(name === service ? 1 : 0);
      expect(many, `spoke.${name}.getWalletBalances`).toHaveBeenCalledTimes(name === service ? 1 : 0);
    }
  });
});

describe('SpokeService.deposit — from Bitcoin', () => {
  const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
  const BTC = spokeChainConfig[BITCOIN].supportedTokens.BTC;
  const HUB_WALLET = '0xd2a11f3b41559e21B926c137Fe7240549BFCd629' as Address;
  const TXID = 'ab'.repeat(32);
  // How the hub records relay chain 322, and the room its BTC vault had left on 2026-12-25.
  const MINTER = '0x0322000000000000000000000000000000000000' as Hex;
  const BTC_ID = '0x0322000000000000000000000000000000000001' as Hex;
  const ROOM = 99_983_092n;

  const { publicClient, chainConfig } = sodax.hubProvider;
  const simulateAbi = parseAbi(['function simulateRecvMessage(uint256 chain, bytes sender, bytes payload)']);
  const deposit = (amount: bigint, skipSimulation = false) =>
    spoke.deposit({
      srcChainKey: BITCOIN,
      srcAddress: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      to: HUB_WALLET,
      token: BTC.address,
      amount,
      data: '0xc0de',
      skipSimulation,
      raw: false,
      walletProvider: mockBitcoinWalletProvider(),
    });

  /** The hub's checks: the registered sender and token, then the vault's room. */
  function stubHub() {
    const reads = vi.spyOn(publicClient, 'readContract').mockImplementation(async ({ functionName, args }) => {
      if (functionName === 'spokeAssetManager' && args?.[0] === 322n) return MINTER;
      if (functionName === 'assetInfo' && args?.[0] === BTC.hubAsset) return [322n, BTC_ID];
      throw new Error(`unexpected hub read ${functionName}`);
    });
    const calls = vi.spyOn(publicClient, 'call').mockImplementation(async ({ to, data }) => {
      const [chain, sender, payload] = decodeFunctionData({ abi: simulateAbi, data: data ?? '0x' }).args;
      const [token, , , amount] = fromRlp(payload, 'hex');
      const known = to === chainConfig.addresses.assetManager && chain === 322n && sender === MINTER;
      const fits = typeof amount === 'string' && BigInt(amount) <= ROOM;
      throw new Error(known && token === BTC_ID && fits ? 'Simulation completed' : 'External call failed');
    });
    return { reads, calls, sent: vi.spyOn(spoke.bitcoin, 'deposit').mockResolvedValue(TXID) };
  }

  it('sends a deposit that fills the vault and refuses one sat more before the wallet opens', async () => {
    const { calls, sent } = stubHub();

    expect(await deposit(ROOM)).toEqual({ ok: true, value: TXID });
    expect(sent).toHaveBeenCalledTimes(1);

    expect(await deposit(ROOM + 1n)).toMatchObject({ ok: false, error: { message: 'External call failed' } });
    expect(sent).toHaveBeenCalledTimes(1);

    // What the relay itself sends: the hub's token id, the address's hash160, the hub wallet, the amount and the calls.
    const [, , payload] = decodeFunctionData({ abi: simulateAbi, data: calls.mock.calls[0]?.[0].data ?? '0x' }).args;
    const hash160 = '0x751e76e8199196d454941c45d1b3a323f1433bd6';
    expect(fromRlp(payload, 'hex')).toEqual([BTC_ID, hash160, HUB_WALLET.toLowerCase(), '0x05f59ef4', '0xc0de']);
  });

  it('sends nothing when the hub cannot be read', async () => {
    const { reads, sent } = stubHub();
    reads.mockRejectedValue(new Error('rpc down'));

    expect(await deposit(20_000n)).toMatchObject({ ok: false, error: { message: 'rpc down' } });
    expect(sent).not.toHaveBeenCalled();
  });

  it('sends without asking the hub under skipSimulation', async () => {
    const { reads, calls, sent } = stubHub();

    expect(await deposit(ROOM + 1n, true)).toEqual({ ok: true, value: TXID });
    expect(sent).toHaveBeenCalledTimes(1);
    expect(reads).not.toHaveBeenCalled();
    expect(calls).not.toHaveBeenCalled();
  });
});

describe('SpokeService.getWalletBalance (chain-agnostic router)', () => {
  it("routes to the chain-type's spoke service, wrapping the value or a thrown error in a Result", async () => {
    const boom = new Error('rpc down');
    const spy = vi.spyOn(spoke.evm, 'getWalletBalance').mockResolvedValueOnce(4_200n).mockRejectedValueOnce(boom);
    const params = { srcChainKey: ARB, srcAddress: SRC, token: xtoken(SRC) };

    expect(await spoke.getWalletBalance(params)).toEqual({ ok: true, value: 4_200n });
    expect(spy).toHaveBeenCalledWith(params);
    expect(await spoke.getWalletBalance(params)).toEqual({ ok: false, error: boom });
  });
});

describe('SpokeService.getWalletBalances (chain-agnostic router)', () => {
  it("routes to the chain-type's spoke service, wrapping the record or a thrown error in a Result", async () => {
    const boom = new Error('rpc down');
    const record = { [SRC]: 1n };
    const spy = vi.spyOn(spoke.evm, 'getWalletBalances').mockResolvedValueOnce(record).mockRejectedValueOnce(boom);
    const params = { srcChainKey: ARB, srcAddress: SRC, tokens: [xtoken(SRC)] };

    expect(await spoke.getWalletBalances(params)).toEqual({ ok: true, value: record });
    expect(spy).toHaveBeenCalledWith(params);
    expect(await spoke.getWalletBalances(params)).toEqual({ ok: false, error: boom });
  });
});

describe('SpokeService.assertReleaseRecipientReady', () => {
  const XRP_ADDRESS = 'rBTwLga3i2gz3doX6Gva3MgEV8ZCD8jjah';
  const check = (chainKey: SpokeChainKey, recipient: Hex) =>
    spoke.assertReleaseRecipientReady({
      feature: 'bridge',
      chainKey,
      recipient,
      token: 'xrpl-token',
      amount: 5n,
      context: { field: 'recipient' },
    });

  it('reads the XRPL account the padded release word decodes to', async () => {
    const checkSpy = vi.spyOn(xrpDestination, 'checkXrpDestination').mockResolvedValue({ ready: true });

    await check(ChainKeys.XRP_MAINNET, encodeRecipient(ChainKeys.XRP_MAINNET, XRP_ADDRESS));

    expect(checkSpy).toHaveBeenCalledWith(spokeChainConfig[ChainKeys.XRP_MAINNET], {
      address: XRP_ADDRESS,
      token: 'xrpl-token',
      amount: 5n,
    });
  });

  it("refuses with the caller's feature, a reason it can branch on, and the SDK call that fixes a trustline refusal", async () => {
    const rows = [
      { reason: 'destination_tag_required', message: /requires a destination tag/ },
      { reason: 'no_trustline', message: /sodax\.spoke\.xrp\.requestTrustline/ },
      { reason: 'trustline_limit', message: /sodax\.spoke\.xrp\.requestTrustline/ },
    ] as const;

    for (const { reason, message } of rows) {
      vi.spyOn(xrpDestination, 'checkXrpDestination').mockResolvedValue({ ready: false, reason });

      const error = await check(ChainKeys.XRP_MAINNET, encodeRecipient(ChainKeys.XRP_MAINNET, XRP_ADDRESS)).catch(
        (e: unknown) => e,
      );

      invariant(isSodaxError(error), `${reason}: expected a SodaxError`);
      expect(error.code, reason).toBe('VALIDATION_FAILED');
      expect(error.feature, reason).toBe('bridge');
      expect(error.message, reason).toMatch(message);
      expect(error.context, reason).toMatchObject({
        phase: 'validate',
        field: 'recipient',
        reason: `xrpl-${reason}`,
      });
    }
  });

  it('does not look up a recipient on a chain that cannot refuse a release', async () => {
    const checkSpy = vi.spyOn(xrpDestination, 'checkXrpDestination');
    const hederaSpy = vi.spyOn(hederaDestination, 'checkHederaDestination');

    await check(ARB, encodeRecipient(ARB, SRC));

    expect(checkSpy).not.toHaveBeenCalled();
    expect(hederaSpy).not.toHaveBeenCalled();
  });

  describe('Hedera', () => {
    const HEDERA = ChainKeys.HEDERA_MAINNET;
    const HEDERA_ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';
    const HTS_TOKEN = '0x000000000000000000000000000000000006f89a';
    const checkHedera = () =>
      spoke.assertReleaseRecipientReady({
        feature: 'swap',
        chainKey: HEDERA,
        recipient: encodeRecipient(HEDERA, HEDERA_ADDRESS),
        token: HTS_TOKEN,
        amount: 5n,
        context: { field: 'dstAddress' },
      });

    it('reads the Hedera account the release pays, for that one token', async () => {
      const checkSpy = vi.spyOn(hederaDestination, 'checkHederaDestination').mockResolvedValue({ ready: true });
      const xrpSpy = vi.spyOn(xrpDestination, 'checkXrpDestination');

      await expect(checkHedera()).resolves.toBeUndefined();

      expect(checkSpy).toHaveBeenCalledWith(spokeChainConfig[HEDERA], { address: HEDERA_ADDRESS, token: HTS_TOKEN });
      expect(xrpSpy).not.toHaveBeenCalled();
    });

    it('refuses an unassociated account and names the SDK call that fixes it', async () => {
      vi.spyOn(hederaDestination, 'checkHederaDestination').mockResolvedValue({
        ready: false,
        reason: 'not_associated',
      });

      const error = await checkHedera().catch((e: unknown) => e);

      invariant(isSodaxError(error), 'expected a SodaxError');
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.feature).toBe('swap');
      expect(error.message).toMatch(/sodax\.spoke\.hedera\.requestAssociation/);
      expect(error.message).toContain(HTS_TOKEN);
      expect(error.context).toMatchObject({ field: 'dstAddress', reason: 'hedera-not_associated' });
    });

    it.each(['account_missing', 'frozen', 'kyc_not_granted'] as const)(
      'refuses a %s account without offering an association',
      async reason => {
        vi.spyOn(hederaDestination, 'checkHederaDestination').mockResolvedValue({ ready: false, reason });

        const error = await checkHedera().catch((e: unknown) => e);

        invariant(isSodaxError(error), 'expected a SodaxError');
        expect(error.message).not.toMatch(/requestAssociation/);
        expect(error.context).toMatchObject({ reason: `hedera-${reason}` });
      },
    );

    it('fails closed when the mirror node cannot be read', async () => {
      vi.spyOn(hederaDestination, 'checkHederaDestination').mockRejectedValue(
        new Error('hedera mirror node: HTTP 503'),
      );

      await expect(checkHedera()).rejects.toThrow(/HTTP 503/);
    });
  });

  describe('Stellar', () => {
    const STELLAR = ChainKeys.STELLAR_MAINNET;
    const STELLAR_ADDRESS = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
    const USDC = spokeChainConfig[STELLAR].supportedTokens.USDC.address;
    const checkStellar = (maxAmount?: bigint) =>
      spoke.assertReleaseRecipientReady({
        feature: 'swap',
        chainKey: STELLAR,
        recipient: encodeRecipient(STELLAR, STELLAR_ADDRESS),
        token: USDC,
        amount: 5n,
        maxAmount,
        context: { field: 'dstAddress' },
      });

    it('reads the decoded Stellar account, sized by maxAmount when the payout can exceed amount', async () => {
      const checkSpy = vi.spyOn(stellarDestination, 'checkStellarDestination').mockResolvedValue({ ready: true });

      await expect(checkStellar()).resolves.toBeUndefined();
      await expect(checkStellar(10n)).resolves.toBeUndefined();

      expect(checkSpy).toHaveBeenNthCalledWith(1, spokeChainConfig[STELLAR], {
        address: STELLAR_ADDRESS,
        token: USDC,
        amount: 5n,
      });
      expect(checkSpy).toHaveBeenNthCalledWith(2, spokeChainConfig[STELLAR], {
        address: STELLAR_ADDRESS,
        token: USDC,
        amount: 10n,
      });
    });

    it.each([
      ['account_not_found', /XLM base reserve/],
      ['no_trustline', /sodax\.spoke\.stellar\.requestTrustline/],
      ['trustline_unauthorized', /issuer must authorize/],
      ['trustline_limit', /sodax\.spoke\.stellar\.requestTrustline/],
    ] as const)('refuses a %s recipient before the hub burns the funds', async (reason, message) => {
      vi.spyOn(stellarDestination, 'checkStellarDestination').mockResolvedValue({ ready: false, reason });

      const error = await checkStellar().catch((e: unknown) => e);

      invariant(isSodaxError(error), 'expected a SodaxError');
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.feature).toBe('swap');
      expect(error.message).toMatch(message);
      expect(error.context).toMatchObject({ phase: 'validate', field: 'dstAddress', reason: `stellar-${reason}` });
    });

    it('fails closed when Horizon cannot be read', async () => {
      vi.spyOn(stellarDestination, 'checkStellarDestination').mockRejectedValue(new Error('horizon 503'));

      await expect(checkStellar()).rejects.toThrow(/horizon 503/);
    });
  });

  describe('NEAR', () => {
    const NEAR = ChainKeys.NEAR_MAINNET;
    const ACCOUNT = 'alice.near';
    const TOKEN_ID = 'usdc.near';
    const checkNear = () =>
      spoke.assertReleaseRecipientReady({
        feature: 'bridge',
        chainKey: NEAR,
        recipient: encodeRecipient(NEAR, ACCOUNT),
        token: TOKEN_ID,
        amount: 5n,
        context: { field: 'recipient' },
      });

    it('passes an account with NEP-141 storage for the token', async () => {
      const registered = vi.spyOn(nearStorage, 'isNearStorageRegistered').mockResolvedValue(true);

      await expect(checkNear()).resolves.toBeUndefined();

      expect(registered).toHaveBeenCalledWith(spokeChainConfig[NEAR].rpcUrl, TOKEN_ID, ACCOUNT);
    });

    it('refuses an account without storage and names the SDK call that fixes it', async () => {
      vi.spyOn(nearStorage, 'isNearStorageRegistered').mockResolvedValue(false);

      const error = await checkNear().catch((e: unknown) => e);

      invariant(isSodaxError(error), 'expected a SodaxError');
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.message).toMatch(/sodax\.spoke\.near\.registerStorage/);
      expect(error.context).toMatchObject({ field: 'recipient', reason: 'near-storage_unregistered' });
    });
  });
});
