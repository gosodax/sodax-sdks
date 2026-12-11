import { beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import {
  ChainKeys,
  MpcRelayPayoutMinimums,
  getChainType,
  getIntentRelayChainId,
  isMpcRelayChainKey,
  spokeChainConfig,
  type SpokeChainKey,
} from '@sodax/types';
import {
  type Address,
  decodeAbiParameters,
  decodeFunctionData,
  encodeAbiParameters,
  type Hex,
  keccak256,
  parseAbiParameters,
} from 'viem';
import { getAddressFromPublicKey } from '@sodax/libs/stacks/core';
import { Sodax } from '../shared/entities/Sodax.js';
import { IntentsAbi } from '../shared/abis/intents.abi.js';
import { encodeAddress, encodeRecipient, reverseEncodeAddress } from '../shared/utils/shared-utils.js';
import { calculateFeeAmount } from '../shared/index.js';
import { mockBitcoinWalletProvider, mockSolanaWalletProvider } from '../test-utils/walletProviders.js';
import { expectErr, expectOk } from '../test-utils/result.js';
import type { CreateIntentParams, Intent } from './SwapService.js';

const sodax = new Sodax({
  solver: { solverApiEndpoint: 'https://api.example.com/v1/intent' },
  swaps: { useBackendSubmitTx: false },
});

const DEADLINE = 1_900_000_000n;
const INPUT_AMOUNT = 10n ** 12n;
const BTC_TRADING = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const STACKS_PUBKEY = `02${'ab'.repeat(32)}`;
const STACKS_STRANGER_PUBKEY = `03${'cd'.repeat(32)}`;
const BTC_STRANGER_TRADING = 'bc1pxwww0ct9ue7e8tdnlmug5m2tamfn7q06sahstg39ys4c9f3340qqxrdu9k';
const EVM_ADDRESS = '0x8888888888888888888888888888888888888888';

type Case = { chainKey: SpokeChainKey; sender: string; refund: string };

const CASES: Case[] = [
  {
    chainKey: ChainKeys.SOLANA_MAINNET,
    sender: 'GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi',
    refund: '5bbkoDPvKvfHFJkfQMWA7ZWVt733XWqnVPg9ExeW1MpQ',
  },
  {
    chainKey: ChainKeys.SUI_MAINNET,
    sender: '0x46b053464f50836328b6158e1e33e5cf66c0e3ebe5004d30459b23acae5047a0',
    refund: '0xf113095ccbadfefbf7bc8b62eb1c894d75ca485843b9bbd351c4a2f78b94ce61',
  },
  {
    chainKey: ChainKeys.STELLAR_MAINNET,
    sender: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
    refund: 'GBVCLJANXFR7ZVYAKGSYHI7EIEB4MBX64VB3JKANYYVR4S5KKTVAQOO6',
  },
  {
    chainKey: ChainKeys.STACKS_MAINNET,
    sender: getAddressFromPublicKey(STACKS_PUBKEY, 'mainnet'),
    refund: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
  },
  {
    chainKey: ChainKeys.ICON_MAINNET,
    sender: 'hx742d35cc6634c0532925a3b8d4c9db96c4b4d8b6',
    refund: 'hx0136a591b8bf330f129fd75686199ee34f09ebbd',
  },
  {
    chainKey: ChainKeys.INJECTIVE_MAINNET,
    sender: 'inj1cml96vmptgw99syqrrz8az79xer2pcgp0a885r',
    refund: 'inj1h0mate3su053jkn2rqppy92egyvtj9q4rcrx4k',
  },
  { chainKey: ChainKeys.NEAR_MAINNET, sender: 'alice.near', refund: 'bob.near' },
  {
    chainKey: ChainKeys.BITCOIN_MAINNET,
    sender: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
    refund: 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr',
  },
  {
    chainKey: ChainKeys.XRP_MAINNET,
    sender: 'rBTwLga3i2gz3doX6Gva3MgEV8ZCD8jjah',
    refund: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De',
  },
  {
    chainKey: ChainKeys.TRON_MAINNET,
    sender: 'TYQvjFWzc2Cnt91LXnk7UJVii3JVfSm69d',
    refund: 'TKEsLgfqRdC9PX88hvW1WWnMhH53qCMe92',
  },
  {
    chainKey: ChainKeys.ZCASH_MAINNET,
    sender: 't1TFab5a31gE6bxzatfs1KSqiportHDCE3X',
    refund: 't1UYsZVJkLPeMjxEtACvSxfWuNmddpWfxzs',
  },
  {
    chainKey: ChainKeys.TON_MAINNET,
    sender: 'deadbeef'.repeat(8),
    refund: 'a77d7c308987010e4467159b51e06eb159a55982c6bc9eecba444194350c63e9',
  },
  {
    chainKey: ChainKeys.CARDANO_MAINNET,
    sender: 'addr1vx9jrppy446d7fwntsh23cy55nzutt4jew6yysvnx9tfxychfqm3y',
    refund: 'addr1v8qud9437f5k3g6s9h0lflk6ueljwq0rkyecdaenxxn8scgu4xfgr',
  },
];
const caseFor = (chainKey: SpokeChainKey): Case => {
  const c = CASES.find(x => x.chainKey === chainKey);
  if (!c) throw new Error(`missing case ${chainKey}`);
  return c;
};
/** The depositing identity: Bitcoin TRADING mode deposits from the trading wallet. */
const depositorOf = (c: Case) => (c.chainKey === ChainKeys.BITCOIN_MAINNET ? BTC_TRADING : c.sender);
/** What a raw cancel passes as srcAddress for an account: a raw Stacks cancel takes its signer public key. */
const rawCancelSrcOf = (c: Case, account: 'sender' | 'stranger') =>
  c.chainKey === ChainKeys.STACKS_MAINNET
    ? account === 'sender'
      ? STACKS_PUBKEY
      : STACKS_STRANGER_PUBKEY
    : account === 'sender'
      ? c.sender
      : c.refund;
/** Non-MPC chains, whose intents the SDK can cancel (Bitcoin TRADING has its own cancel path). */
const CANCELLABLE = CASES.filter(c => !isMpcRelayChainKey(c.chainKey) && c.chainKey !== ChainKeys.BITCOIN_MAINNET);

/** Same inputs as the real factory read (`getDeployedAddress(relayChainId, encodeAddress)`), so the identity matters. */
function hubWalletOf(address: string, chainKey: SpokeChainKey): Address {
  const salt = encodeAbiParameters(parseAbiParameters('uint256, bytes'), [
    BigInt(getIntentRelayChainId(chainKey)),
    encodeAddress(chainKey, address),
  ]);
  return `0x${keccak256(salt).slice(26)}`;
}

function inputTokenFor(chainKey: SpokeChainKey): string {
  const tokens = Object.values(spokeChainConfig[chainKey].supportedTokens);
  const minimums = MpcRelayPayoutMinimums[chainKey];
  const token = minimums
    ? tokens.find(t => t.address in minimums || t.address.toLowerCase() in minimums)
    : tokens.find(t => sodax.config.getSpokeTokenFromOriginalAssetAddress(chainKey, t.address) !== undefined);
  if (!token) throw new Error(`no usable input token on ${chainKey}`);
  return token.address;
}

const arbitrumToken = Object.values(spokeChainConfig[ChainKeys.ARBITRUM_MAINNET].supportedTokens)[0];

function paramsFor({ chainKey, sender }: Case, refundAddress?: string): CreateIntentParams {
  return {
    inputToken: inputTokenFor(chainKey),
    outputToken: arbitrumToken?.address ?? '',
    inputAmount: INPUT_AMOUNT,
    minOutputAmount: 1_000_000n,
    deadline: DEADLINE,
    allowPartialFill: false,
    srcChainKey: chainKey,
    dstChainKey: ChainKeys.ARBITRUM_MAINNET,
    srcAddress: sender,
    ...(refundAddress === undefined ? {} : { refundAddress }),
    dstAddress: '0x2222222222222222222222222222222222222222',
    solver: '0x0000000000000000000000000000000000000000',
    data: '0x',
  };
}

const build = (params: CreateIntentParams) =>
  params.srcChainKey === ChainKeys.STACKS_MAINNET
    ? sodax.swaps.createIntent({
        params: { ...params, srcChainKey: ChainKeys.STACKS_MAINNET },
        raw: true,
        extras: { srcPublicKey: STACKS_PUBKEY },
      })
    : sodax.swaps.createIntent({ params, raw: true });

/** The `createIntent` argument inside the hub-wallet calls the spoke deposit carries. */
function decodeCreateIntentArg(payload: Hex) {
  const [calls] = decodeAbiParameters(parseAbiParameters('(address,uint256,bytes)[]'), payload);
  const decoded = calls.flatMap(([, , data]) => {
    try {
      const call = decodeFunctionData({ abi: IntentsAbi, data });
      return call.functionName === 'createIntent' ? [call.args[0]] : [];
    } catch {
      return [];
    }
  });
  expect(decoded).toHaveLength(1);
  return decoded[0];
}

/** Lowercases strings and stringifies bigints, so checksummed and plain hex compare equal. */
const normalize = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (_, v) =>
      typeof v === 'bigint' ? v.toString() : typeof v === 'string' ? v.toLowerCase() : v,
    ),
  );

/** `undefined` when built; otherwise the refused field, so an unrelated failure cannot pass as a refusal. */
async function refusedField(params: CreateIntentParams): Promise<string | undefined> {
  const result = await build(params);
  if (result.ok) return undefined;
  return result.error.context?.field ?? `no field: ${result.error.message}`;
}

const sourceChecks = (chainKey: SpokeChainKey) =>
  checkRecipient.mock.calls.map(([arg]) => arg).filter(arg => arg.chainKey === chainKey);

let deposit: MockInstance<typeof sodax.spoke.deposit>;
let checkRecipient: MockInstance<typeof sodax.spoke.checkReleaseRecipient>;
let sendMessage: MockInstance<typeof sodax.spoke.sendMessage>;

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(sodax.hubProvider, 'getUserHubWalletAddress').mockImplementation(async (a, c) => hubWalletOf(a, c));
  vi.spyOn(sodax.spoke.bitcoin, 'getEffectiveWalletAddress').mockImplementation(async personal =>
    personal === caseFor(ChainKeys.BITCOIN_MAINNET).sender ? BTC_TRADING : BTC_STRANGER_TRADING,
  );
  vi.spyOn(sodax.spoke, 'isAllowanceValid').mockResolvedValue({ ok: true, value: true });
  deposit = vi.spyOn(sodax.spoke, 'deposit').mockResolvedValue({ ok: true, value: { raw: 'tx' } });
  checkRecipient = vi.spyOn(sodax.spoke, 'checkReleaseRecipient').mockResolvedValue({ ready: true });
  sendMessage = vi.spyOn(sodax.spoke, 'sendMessage').mockResolvedValue({ ok: true, value: 'tx' });
  hubClockAt(DEADLINE);
});

// The hub clock decides whether a non-owner may cancel; tests set it rather than read a live block.
function hubClockAt(timestamp: bigint) {
  type HubBlock = Awaited<ReturnType<typeof sodax.hubProvider.publicClient.getBlock>>;
  // Only `timestamp` is read; a full viem Block fixture would be noise.
  const block = { timestamp } as unknown as HubBlock;
  return vi.spyOn(sodax.hubProvider.publicClient, 'getBlock').mockResolvedValue(block);
}

describe('createIntent with a refundAddress on non-EVM sources', () => {
  it.each(CASES)('$chainKey: only srcAddress changes; the sender still owns and deposits', async c => {
    const depositor = depositorOf(c);
    const refundWord = encodeRecipient(c.chainKey, c.refund);

    const plain = expectOk(await build(paramsFor(c)), `${c.chainKey} without refund`);
    const plainChecks = sourceChecks(c.chainKey);
    checkRecipient.mockClear();
    const withRefund = expectOk(await build(paramsFor(c, c.refund)), `${c.chainKey} with refund`);
    const refundChecks = sourceChecks(c.chainKey);

    // The intent: srcAddress is the only field that differs (intentId is random per build).
    expect(plain.intent.srcAddress).toBe(encodeRecipient(c.chainKey, depositor));
    expect(withRefund.intent.srcAddress).toBe(refundWord);
    expect({ ...withRefund.intent, intentId: 0n, srcAddress: '0x' }).toEqual({
      ...plain.intent,
      intentId: 0n,
      srcAddress: '0x',
    });

    // Ownership: the depositor's hub wallet, never the refund address's.
    expect(withRefund.intent.creator).toBe(hubWalletOf(depositor, c.chainKey));
    expect(withRefund.intent.creator).not.toBe(hubWalletOf(c.refund, c.chainKey));

    // The deposit: from the depositor, to its hub wallet, carrying the payload the hub wallet executes.
    expect(deposit).toHaveBeenCalledTimes(2);
    expect(deposit.mock.calls[0]?.[0]).toMatchObject({
      srcAddress: depositor,
      to: plain.intent.creator,
      data: plain.relayData.payload,
    });
    expect(deposit.mock.calls[1]?.[0]).toMatchObject({
      srcAddress: depositor,
      to: withRefund.intent.creator,
      token: inputTokenFor(c.chainKey),
      amount: INPUT_AMOUNT,
      data: withRefund.relayData.payload,
    });
    const { feeAmount: _fee, ...intentFields } = withRefund.intent;
    expect(normalize(decodeCreateIntentArg(withRefund.relayData.payload))).toEqual(normalize(intentFields));

    // Readiness on the source chain: params.srcAddress for nothing, or the refund address for the whole input.
    expect(plainChecks).toEqual([
      expect.objectContaining({ recipient: encodeRecipient(c.chainKey, c.sender), amount: 0n }),
    ]);
    expect(refundChecks).toEqual([expect.objectContaining({ recipient: refundWord, amount: INPUT_AMOUNT })]);

    // The word decodes to the refund address. TON stores its v4R2 wallet hash, which does not invert.
    if (c.chainKey === ChainKeys.TON_MAINNET) {
      expect(refundWord).not.toBe(encodeAddress(c.chainKey, c.refund));
    } else {
      expect(reverseEncodeAddress(c.chainKey, refundWord)).toBe(c.refund);
    }
  });

  it('refuses an address of another chain family, except where the formats overlap', async () => {
    const samples = [
      ...CASES.map(c => ({ family: getChainType(c.chainKey), address: c.refund })),
      { family: 'EVM', address: EVM_ADDRESS },
    ];
    const accepted: string[] = [];
    const otherFailures: string[] = [];
    for (const c of CASES) {
      for (const sample of samples.filter(s => s.family !== getChainType(c.chainKey))) {
        const field = await refusedField(paramsFor(c, sample.address));
        if (field === undefined) accepted.push(`${c.chainKey} <- ${sample.family}`);
        else if (field !== 'refundAddress') otherFailures.push(`${c.chainKey} <- ${sample.family}: ${field}`);
      }
    }
    expect(otherFailures).toEqual([]);
    // Documents the format overlaps the SDK cannot tell apart: Sui and TON both take 32-byte hex, Sui left-pads a
    // 20-byte EVM address, and a NEAR account id may be any lowercase name, 64-hex implicit or 0x eth-implicit.
    expect(accepted.sort()).toEqual(
      [
        'near <- BITCOIN',
        'near <- CARDANO',
        'near <- EVM',
        'near <- ICON',
        'near <- INJECTIVE',
        'near <- TON',
        'sui <- EVM',
        'sui <- TON',
        'ton <- SUI',
      ].sort(),
    );
  });

  it('TON takes a public key, not a friendly address', async () => {
    const friendly = 'UQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqEBI';
    expectErr(await build(paramsFor(caseFor(ChainKeys.TON_MAINNET), friendly)), 'VALIDATION_FAILED', {
      field: 'refundAddress',
    });
  });

  it.each([
    ChainKeys.STELLAR_MAINNET,
    ChainKeys.XRP_MAINNET,
    ChainKeys.NEAR_MAINNET,
  ])('%s: a refund address that cannot receive the token blocks createIntent and isAllowanceValid', async chainKey => {
    const c = caseFor(chainKey);
    const refundWord = encodeRecipient(chainKey, c.refund);
    checkRecipient.mockImplementation(async ({ recipient }) =>
      recipient === refundWord
        ? { ready: false, reason: `${chainKey}-refused`, message: 'cannot receive' }
        : { ready: true },
    );

    expectErr(await build(paramsFor(c, c.refund)), 'VALIDATION_FAILED', {
      field: 'refundAddress',
      reason: `${chainKey}-refused`,
    });
    expect(deposit).not.toHaveBeenCalled();
    // The sender is never checked on the refund side once a refund address is given.
    expect(sourceChecks(chainKey).map(arg => arg.recipient)).toEqual([refundWord]);

    expect(expectOk(await sodax.swaps.isAllowanceValid({ params: paramsFor(c, c.refund), raw: true }))).toBe(false);
    // Without the refund address the same swap is ready: only the refund side was refused.
    expect(expectOk(await sodax.swaps.isAllowanceValid({ params: paramsFor(c), raw: true }))).toBe(true);
  });

  it.each(
    CASES.filter(c => c.chainKey !== ChainKeys.BITCOIN_MAINNET),
  )('$chainKey: refundAddress equal to the sender is treated as absent, even with no deadline', async c => {
    // MPC-relay intents need a deadline of their own, refund address or not.
    const deadline = isMpcRelayChainKey(c.chainKey) ? DEADLINE : 0n;
    const plain = expectOk(await build({ ...paramsFor(c), deadline }));
    const same = expectOk(await build({ ...paramsFor(c, c.sender), deadline }));
    expect({ ...same.intent, intentId: 0n }).toEqual({ ...plain.intent, intentId: 0n });
    // The refund side asks the depositor for no extra room, as without the field.
    expect(sourceChecks(c.chainKey).map(arg => arg.amount)).toEqual([0n, 0n]);
  });

  it('Bitcoin TRADING: a refund to the personal wallet is a real redirect from the trading address, so it is kept', async () => {
    const btc = caseFor(ChainKeys.BITCOIN_MAINNET);
    expect(sodax.spoke.bitcoin.walletMode).toBe('TRADING');
    expectErr(await build({ ...paramsFor(btc, btc.sender), deadline: 0n }), 'VALIDATION_FAILED', {
      field: 'refundAddress',
    });
    const { intent } = expectOk(await build(paramsFor(btc, btc.sender)));
    expect(intent.srcAddress).toBe(encodeRecipient(ChainKeys.BITCOIN_MAINNET, btc.sender));
  });

  it.each([
    [ChainKeys.BITCOIN_MAINNET, 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx'],
    [ChainKeys.BITCOIN_MAINNET, 'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn'],
    [ChainKeys.BITCOIN_MAINNET, '2MzQwSSnBHWHqSAqtTVQ6v47XtaisrJa1Vc'],
    [ChainKeys.STACKS_MAINNET, 'ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKQYAC0RQ'],
    [ChainKeys.STACKS_MAINNET, 'SN2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKP6D2ZK9'],
  ])('%s: a testnet refund address %s is refused on the mainnet source', async (chainKey, refund) => {
    expectErr(await build(paramsFor(caseFor(chainKey), refund)), 'VALIDATION_FAILED', { field: 'refundAddress' });
    expect(deposit).not.toHaveBeenCalled();
  });

  it.each([
    [ChainKeys.BITCOIN_MAINNET, '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2'],
    [ChainKeys.BITCOIN_MAINNET, '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy'],
    [ChainKeys.STACKS_MAINNET, 'SM2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKQVX8X0G'],
  ])('%s: a mainnet refund address %s is accepted', async (chainKey, refund) => {
    expectOk(await build(paramsFor(caseFor(chainKey), refund)));
  });

  it.each([
    [ChainKeys.STELLAR_MAINNET, 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'],
    [ChainKeys.STACKS_MAINNET, 'SP000000000000000000002Q6VF78'],
    [ChainKeys.ICON_MAINNET, 'hx0000000000000000000000000000000000000000'],
    [ChainKeys.ICON_MAINNET, 'cx0000000000000000000000000000000000000000'],
    [ChainKeys.TON_MAINNET, '00'.repeat(32)],
    [ChainKeys.SOLANA_MAINNET, '11111111111111111111111111111111'],
    [ChainKeys.SUI_MAINNET, '0x0'],
    [ChainKeys.TRON_MAINNET, 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb'],
  ])('%s: the all-zero account %s is refused as a refund address', async (chainKey, refund) => {
    expectErr(await build(paramsFor(caseFor(chainKey), refund)), 'VALIDATION_FAILED', { field: 'refundAddress' });
    expect(deposit).not.toHaveBeenCalled();
  });

  it('asks a separate refund address for room for the input less the partner fee, which is what it is refunded', async () => {
    const xrp = caseFor(ChainKeys.XRP_MAINNET);
    const partnerFee = { address: '0x00000000000000000000000000000000feec0b02', percentage: 100 } as const;
    const refundAmount = INPUT_AMOUNT - calculateFeeAmount(INPUT_AMOUNT, partnerFee);
    expect(refundAmount).toBeLessThan(INPUT_AMOUNT);

    expectOk(
      await sodax.swaps.isAllowanceValid({ params: paramsFor(xrp, xrp.refund), raw: true, extras: { partnerFee } }),
    );
    expectOk(await sodax.swaps.createIntent({ params: paramsFor(xrp, xrp.refund), raw: true, extras: { partnerFee } }));
    expect(sourceChecks(ChainKeys.XRP_MAINNET)).toEqual([
      expect.objectContaining({ recipient: encodeRecipient(ChainKeys.XRP_MAINNET, xrp.refund), amount: refundAmount }),
      expect.objectContaining({ recipient: encodeRecipient(ChainKeys.XRP_MAINNET, xrp.refund), amount: refundAmount }),
    ]);
  });

  it.each(CASES)('$chainKey: a refund address without a deadline is refused', async c => {
    expectErr(await build({ ...paramsFor(c, c.refund), deadline: 0n }), 'VALIDATION_FAILED', {
      field: 'refundAddress',
    });
    expect(deposit).not.toHaveBeenCalled();
  });
});

describe('cancelling a refund-address intent on non-EVM sources', () => {
  const builtIntent = async (c: Case, refundAddress?: string): Promise<Intent> =>
    expectOk(await build(paramsFor(c, refundAddress))).intent;

  it.each(
    CANCELLABLE,
  )('$chainKey: a raw cancel without srcAddress still works for an intent with no refund address', async c => {
    const intent = await builtIntent(c);
    expectOk(await sodax.swaps.createCancelIntent({ params: { srcChainKey: c.chainKey, intent }, raw: true }));
    expect(sendMessage.mock.calls[0]?.[0]).toMatchObject({ srcAddress: c.sender, dstAddress: intent.creator });
  });

  it('Sui: a short-form sender still owns its intent after the srcAddress round trip', async () => {
    const sui = { ...caseFor(ChainKeys.SUI_MAINNET), sender: '0x2' };
    const intent = await builtIntent(sui);
    expectOk(await sodax.swaps.createCancelIntent({ params: { srcChainKey: sui.chainKey, intent }, raw: true }));
    expect(sendMessage.mock.calls[0]?.[0]).toMatchObject({
      srcAddress: reverseEncodeAddress(sui.chainKey, intent.srcAddress),
      dstAddress: intent.creator,
    });
    expect(intent.creator).toBe(hubWalletOf('0x2', sui.chainKey));
  });

  it.each(CANCELLABLE)('$chainKey: a raw cancel of a refund intent needs the owner as srcAddress', async c => {
    const intent = await builtIntent(c, c.refund);
    expectErr(
      await sodax.swaps.createCancelIntent({ params: { srcChainKey: c.chainKey, intent }, raw: true }),
      'VALIDATION_FAILED',
      {
        field: 'srcAddress',
      },
    );
    expect(sendMessage).not.toHaveBeenCalled();

    const srcAddress = rawCancelSrcOf(c, 'sender');
    expectOk(
      await sodax.swaps.createCancelIntent({ params: { srcChainKey: c.chainKey, intent, srcAddress }, raw: true }),
    );
    expect(sendMessage.mock.calls[0]?.[0]).toMatchObject({ srcAddress, dstAddress: intent.creator });
  });

  it.each(
    CANCELLABLE,
  )('$chainKey: a raw cancel naming a non-owner as srcAddress is refused before the hub deadline', async c => {
    const intent = await builtIntent(c, c.refund);
    expectErr(
      await sodax.swaps.createCancelIntent({
        params: { srcChainKey: c.chainKey, intent, srcAddress: rawCancelSrcOf(c, 'stranger') },
        raw: true,
      }),
      'VALIDATION_FAILED',
      { field: 'srcAddress' },
    );
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("Stacks: a raw non-owner cancel past the deadline runs on the hub wallet of its public key's address", async () => {
    const stacks = caseFor(ChainKeys.STACKS_MAINNET);
    const intent = await builtIntent(stacks, stacks.refund);
    hubClockAt(DEADLINE + 1n);

    expectOk(
      await sodax.swaps.createCancelIntent({
        params: { srcChainKey: ChainKeys.STACKS_MAINNET, intent, srcAddress: STACKS_STRANGER_PUBKEY },
        raw: true,
      }),
    );
    expect(sendMessage.mock.calls[0]?.[0]).toMatchObject({
      srcAddress: STACKS_STRANGER_PUBKEY,
      dstAddress: hubWalletOf(getAddressFromPublicKey(STACKS_STRANGER_PUBKEY, 'mainnet'), ChainKeys.STACKS_MAINNET),
    });
  });

  it('Stacks: a raw cancel whose srcAddress is not a public key is refused before signing', async () => {
    const stacks = caseFor(ChainKeys.STACKS_MAINNET);
    const intent = await builtIntent(stacks, stacks.refund);
    expectErr(
      await sodax.swaps.createCancelIntent({
        params: { srcChainKey: ChainKeys.STACKS_MAINNET, intent, srcAddress: stacks.sender },
        raw: true,
      }),
      'VALIDATION_FAILED',
      { field: 'srcAddress' },
    );
    expect(sendMessage).not.toHaveBeenCalled();
  });

  describe("Bitcoin (TRADING): the hub wallet derives from the sender's trading wallet", () => {
    const btc = caseFor(ChainKeys.BITCOIN_MAINNET);
    const rawCancel = (intent: Intent, srcAddress: string) =>
      sodax.swaps.createCancelIntent({
        params: { srcChainKey: ChainKeys.BITCOIN_MAINNET, intent, srcAddress },
        raw: true,
      });
    const walletCancel = (intent: Intent, personal: string) =>
      sodax.swaps.createCancelIntent({
        params: { srcChainKey: ChainKeys.BITCOIN_MAINNET, intent },
        raw: false,
        walletProvider: mockBitcoinWalletProvider({ getWalletAddress: vi.fn().mockResolvedValue(personal) }),
      });

    it.each([
      ['raw with srcAddress', rawCancel],
      ['default wallet path', walletCancel],
    ] as const)('%s: the owner cancels through intent.creator without reading the hub clock', async (_, cancel) => {
      expect(sodax.spoke.bitcoin.walletMode).toBe('TRADING');
      const intent = await builtIntent(btc, btc.refund);
      const getBlock = hubClockAt(DEADLINE);

      expectOk(await cancel(intent, btc.sender));
      expect(sendMessage.mock.calls[0]?.[0]).toMatchObject({ srcAddress: btc.sender, dstAddress: intent.creator });
      expect(intent.creator).toBe(hubWalletOf(BTC_TRADING, ChainKeys.BITCOIN_MAINNET));
      expect(getBlock).not.toHaveBeenCalled();
    });

    it.each([
      ['raw with srcAddress', rawCancel],
      ['default wallet path', walletCancel],
    ] as const)('%s: a non-owner is refused before the hub deadline, and cancels through its own hub wallet after it', async (_, cancel) => {
      const intent = await builtIntent(btc, btc.refund);

      expectErr(await cancel(intent, btc.refund), 'VALIDATION_FAILED', { field: 'srcAddress' });
      expect(sendMessage).not.toHaveBeenCalled();

      hubClockAt(DEADLINE + 1n);
      expectOk(await cancel(intent, btc.refund));
      expect(sendMessage.mock.calls[0]?.[0]).toMatchObject({
        srcAddress: btc.refund,
        dstAddress: hubWalletOf(BTC_STRANGER_TRADING, ChainKeys.BITCOIN_MAINNET),
      });
    });
  });

  it.each(
    CASES.filter(c => isMpcRelayChainKey(c.chainKey)),
  )('$chainKey (MPC relay): the SDK refuses to cancel; the refund comes once the intent expires', async c => {
    const intent = await builtIntent(c, c.refund);
    expectErr(
      await sodax.swaps.createCancelIntent({
        params: { srcChainKey: c.chainKey, intent, srcAddress: c.sender },
        raw: true,
      }),
      'VALIDATION_FAILED',
      { field: 'srcChainKey' },
    );
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('Solana: a non-owner is refused before the hub deadline, and cancels through its own hub wallet after it', async () => {
    const solana = caseFor(ChainKeys.SOLANA_MAINNET);
    const intent = await builtIntent(solana, solana.refund);
    const cancel = () =>
      sodax.swaps.createCancelIntent({
        params: { srcChainKey: ChainKeys.SOLANA_MAINNET, intent },
        raw: false,
        walletProvider: mockSolanaWalletProvider({ getWalletAddress: vi.fn().mockResolvedValue(solana.refund) }),
      });

    expectErr(await cancel(), 'VALIDATION_FAILED', { field: 'srcAddress' });
    expect(sendMessage).not.toHaveBeenCalled();

    hubClockAt(DEADLINE + 1n);
    expectOk(await cancel());
    expect(sendMessage.mock.calls[0]?.[0]).toMatchObject({
      srcAddress: solana.refund,
      dstAddress: hubWalletOf(solana.refund, ChainKeys.SOLANA_MAINNET),
    });
  });
});
