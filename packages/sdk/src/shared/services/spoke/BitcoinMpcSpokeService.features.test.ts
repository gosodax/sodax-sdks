// MPC Bitcoin as a bridge, swap and money-market endpoint (AC4): accepted as source and destination, and a payout below
// the relay minimum refused before anything is signed.
import {
  bitcoinMpcSupportedTokens,
  bitcoinSupportedTokens,
  ChainKeys,
  type HttpUrl,
  type SpokeChainKey,
} from '@sodax/types';
import { decodeAbiParameters, decodeFunctionData, type Address, type Hex } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import { Sodax } from '../../entities/Sodax.js';
import { expectErr } from '../../../test-utils/result.js';
import { encodeRecipient } from '../../utils/shared-utils.js';
import type { CreateIntentParams } from '../../../swap/SwapService.js';

const CHAIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BTC = bitcoinMpcSupportedTokens.BTC;
const OWNER = 'bc1p2yt8xuv22yy2jhtlg957eyucfsf5wdegtq0gy6khz57hmkv2jrps2xhc5e';
const HUB_WALLET = '0x56eb72740a4dCcC39ab7b1Ca8DDA1A9C0c786468' as Address;
const EVM_USER = '0x1111111111111111111111111111111111111111';
const ARB_USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';
const TAPROOT_KEY = '02ab';
const secondsFromNow = (seconds: number): bigint => BigInt(Math.floor(Date.now() / 1000) + seconds);

describe('bridge', () => {
  const sodax = new Sodax({ logger: 'silent' });
  const params = (amount: bigint) => ({
    srcChainKey: CHAIN,
    srcAddress: OWNER,
    srcToken: BTC.address,
    dstChainKey: CHAIN,
    dstToken: BTC.address,
    recipient: OWNER,
    amount,
  });

  it('bridges MPC BTC to and from RadFi BTC through the shared sodaBTC vault', () => {
    expect(sodax.bridge.isBridgeable({ from: BTC, to: bitcoinSupportedTokens.BTC })).toBe(true);
    expect(sodax.bridge.isBridgeable({ from: bitcoinSupportedTokens.BTC, to: BTC })).toBe(true);
  });

  it('refuses a payout under the 2,546 sat floor and encodes one at it', () => {
    expect(() => sodax.bridge.buildBridgeData(params(2_545n), BTC, BTC, undefined)).toThrow(/at least 0.00002546 BTC/);
    expect(sodax.bridge.buildBridgeData(params(2_546n), BTC, BTC, undefined)).toMatch(/^0x[0-9a-f]+$/i);
  });
});

describe('money market', () => {
  const sodax = new Sodax({ logger: 'silent' });
  const transferAbi = [
    {
      type: 'function',
      name: 'transfer',
      inputs: [
        { type: 'address', name: 'token' },
        { type: 'bytes', name: 'to' },
        { type: 'uint256', name: 'amount' },
        { type: 'bytes', name: 'data' },
      ],
      outputs: [],
      stateMutability: 'nonpayable',
    },
  ] as const;

  it('lists MPC BTC as a money-market token', () => {
    expect(sodax.config.isMoneyMarketSupportedToken(CHAIN, BTC.address)).toBe(true);
  });

  it('refuses a withdrawal under the floor and pays one at it to the recipient script', () => {
    // The withdraw intent passes the encoded recipient, as here.
    const recipient = encodeRecipient(CHAIN, OWNER) as Address;
    const build = (amount: bigint) =>
      sodax.moneyMarket.buildWithdrawData(HUB_WALLET, recipient, BTC.address, amount, CHAIN);
    expect(() => build(2_000n)).toThrow(/greater than 0.00002 BTC/);
    expect(() => build(2_545n)).toThrow(/at least 0.00002546 BTC/);

    const [calls] = decodeAbiParameters(
      [{ type: 'tuple[]', components: [{ type: 'address' }, { type: 'uint256' }, { type: 'bytes' }] }],
      build(2_546n),
    );
    const transfer = calls
      .map(([, , callData]) => {
        try {
          return decodeFunctionData({ abi: transferAbi, data: callData as Hex });
        } catch {
          return undefined;
        }
      })
      .find(decoded => decoded !== undefined);
    expect(transfer?.args[1]).toBe(recipient);
  });
  describe('raw deposits from a Taproot address', () => {
    const rawDeposit = {
      from: OWNER,
      to: 'bc1qreserve',
      value: 10_000n,
      data: '00',
      token: BTC.address,
      psbt: 'cHNidP8=',
    };
    const actions = [
      {
        action: 'supply',
        create: (sodax: Sodax, srcPublicKey?: string) =>
          sodax.moneyMarket.createSupplyIntent<typeof CHAIN, true>({
            raw: true,
            params: { srcChainKey: CHAIN, srcAddress: OWNER, token: BTC.address, amount: 10_000n, action: 'supply' },
            extras: srcPublicKey === undefined ? undefined : { srcPublicKey },
          }),
      },
      {
        action: 'repay',
        create: (sodax: Sodax, srcPublicKey?: string) =>
          sodax.moneyMarket.createRepayIntent<typeof CHAIN, true>({
            raw: true,
            params: { srcChainKey: CHAIN, srcAddress: OWNER, token: BTC.address, amount: 10_000n, action: 'repay' },
            extras: srcPublicKey === undefined ? undefined : { srcPublicKey },
          }),
      },
    ] as const;

    for (const { action, create } of actions) {
      it(`${action}: refuses a raw deposit without srcPublicKey before reading the hub`, async () => {
        const sodax = new Sodax({ logger: 'silent' });
        const hubLookup = vi.spyOn(sodax.hubProvider, 'getUserHubWalletAddress');
        const result = await create(sodax);
        expectErr(result, 'VALIDATION_FAILED', { field: 'srcPublicKey' });
        expect(hubLookup).not.toHaveBeenCalled();
      });

      it(`${action}: passes srcPublicKey to the spoke deposit`, async () => {
        const sodax = new Sodax({ logger: 'silent' });
        vi.spyOn(sodax.hubProvider, 'getUserHubWalletAddress').mockResolvedValue(HUB_WALLET);
        const deposit = vi.spyOn(sodax.spoke, 'deposit').mockResolvedValue({ ok: true, value: rawDeposit });
        const result = await create(sodax, TAPROOT_KEY);
        expect(result.ok).toBe(true);
        expect(deposit.mock.calls[0]?.[0]).toMatchObject({ srcAddress: OWNER, srcPublicKey: TAPROOT_KEY, raw: true });
      });
    }
  });
});

describe('swap', () => {
  const intent = (overrides: Partial<CreateIntentParams<SpokeChainKey>>): CreateIntentParams<SpokeChainKey> => ({
    inputToken: BTC.address,
    outputToken: ARB_USDC,
    inputAmount: 10_000n,
    minOutputAmount: 1_000_000n,
    deadline: secondsFromNow(7_200),
    allowPartialFill: false,
    srcChainKey: CHAIN,
    dstChainKey: ChainKeys.ARBITRUM_MAINNET,
    srcAddress: OWNER,
    dstAddress: EVM_USER,
    solver: '0x0000000000000000000000000000000000000000',
    data: '0x',
    ...overrides,
  });

  const run = async (
    params: CreateIntentParams<SpokeChainKey>,
    solverApiEndpoint: HttpUrl = 'https://api.example.com/v1/intent',
  ) => {
    const sodax = new Sodax({ logger: 'silent', solver: { solverApiEndpoint } });
    const pastValidation = vi
      .spyOn(sodax.hubProvider, 'getUserHubWalletAddress')
      .mockRejectedValue(new Error('past validation'));
    const result = await sodax.swaps.createIntent<typeof CHAIN, true>({
      params: params as CreateIntentParams<typeof CHAIN>,
      raw: true,
      extras: { srcPublicKey: TAPROOT_KEY }, // OWNER is a Taproot address
    });
    return { result, pastValidation };
  };

  it('accepts MPC BTC as the source and refuses a refund under the floor before signing', async () => {
    expect((await run(intent({}))).pastValidation).toHaveBeenCalled();
    const low = await run(intent({ inputAmount: 2_000n }));
    expectErr(low.result, 'VALIDATION_FAILED', { field: 'inputAmount' });
    expect(low.pastValidation).not.toHaveBeenCalled();
  });

  it('accepts MPC BTC as the destination and refuses a payout under the floor before signing', async () => {
    const toBtc = (minOutputAmount: bigint) =>
      intent({
        srcChainKey: ChainKeys.ARBITRUM_MAINNET,
        srcAddress: EVM_USER,
        inputToken: ARB_USDC,
        inputAmount: 1_000_000n,
        dstChainKey: CHAIN,
        dstAddress: OWNER,
        outputToken: BTC.address,
        minOutputAmount,
      });
    expect((await run(toBtc(10_000n))).pastValidation).toHaveBeenCalled();
    const low = await run(toBtc(2_000n));
    expectErr(low.result, 'VALIDATION_FAILED', { field: 'minOutputAmount' });
    expect(low.pastValidation).not.toHaveBeenCalled();
  });

  it('refuses a swap from MPC BTC without a deadline (a limit order) before signing', async () => {
    const { result, pastValidation } = await run(intent({ deadline: 0n }));
    expectErr(result, 'VALIDATION_FAILED', { field: 'deadline' });
    expect(pastValidation).not.toHaveBeenCalled();
  });

  it('refuses a swap from MPC BTC whose deadline would pass before the deposit confirms', async () => {
    const { result, pastValidation } = await run(intent({ deadline: secondsFromNow(300) }));
    expectErr(result, 'VALIDATION_FAILED', { field: 'deadline' });
    expect(pastValidation).not.toHaveBeenCalled();
    // An hour from a hub block that trails the local clock by a few seconds still passes.
    expect((await run(intent({ deadline: secondsFromNow(3_590) }))).pastValidation).toHaveBeenCalled();
  });

  it('does not apply the Bitcoin deadline floor to a swap into MPC BTC', async () => {
    const toBtc = intent({
      srcChainKey: ChainKeys.ARBITRUM_MAINNET,
      srcAddress: EVM_USER,
      inputToken: ARB_USDC,
      inputAmount: 1_000_000n,
      dstChainKey: CHAIN,
      dstAddress: OWNER,
      outputToken: BTC.address,
      minOutputAmount: 10_000n,
      deadline: 0n,
    });
    expect((await run(toBtc)).pastValidation).toHaveBeenCalled();
  });

  it('refuses MPC BTC on the production solver, which does not route relay chain 322 yet', async () => {
    const { result, pastValidation } = await run(intent({}), 'https://api.sodax.com/v1/intent');
    expectErr(result, 'VALIDATION_FAILED', { field: 'inputToken' });
    expect(pastValidation).not.toHaveBeenCalled();
  });
});
