import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChainKeys, spokeChainConfig, type SpokeChainKey } from '@sodax/types';
import * as v from 'valibot';
import { Sodax } from '../../../Sodax.js';
import { encodeRecipient } from '../../utils/shared-utils.js';
import { serve, type Reply, type Sent } from '../../../test-utils/scriptedFetch.js';
import fixture from './release-recipient-requests.fixture.json' with { type: 'json' };
import { chains, features } from '../../../all.js';

/**
 * Replays every recipient check against scripted HTTP replies and compares the requests sent and the answer given
 * with the recording (see `recordedFrom` in the fixture). A refused recipient is where burned funds would be lost,
 * so a changed row is a changed check.
 */
type Scenario = {
  name: string;
  chainKey: SpokeChainKey;
  recipient: string;
  token: string;
  amount: bigint;
  maxAmount?: bigint;
  reply: (sent: Sent, nth: number) => Reply;
};

type Case = Pick<Scenario, 'name' | 'token' | 'reply'> & Partial<Scenario>;

/** The scenarios of one chain: each case on top of what all of them share. */
const within = (shared: Pick<Scenario, 'chainKey' | 'recipient' | 'amount'>, cases: Case[]): Scenario[] =>
  cases.map(scenario => ({ ...shared, ...scenario }));

const ok = (json: unknown): Reply => ({ status: 200, json });
const never = (): Reply => ({ fails: 'no request expected' });

const sodax = new Sodax({ chains, features });

async function run(scenario: Scenario): Promise<unknown> {
  const sent = serve(scenario.reply);
  const { chainKey, recipient, token, amount, maxAmount } = scenario;
  const outcome = sodax.spoke
    .checkReleaseRecipient({ chainKey, recipient: encodeRecipient(chainKey, recipient), token, amount, maxAmount })
    .then(
      readiness => readiness,
      () => ({ throws: true }),
    );
  await vi.runAllTimersAsync();
  return { sent, outcome: await outcome };
}

// --- Stellar -----------------------------------------------------------------------------------------------------
const stellar = spokeChainConfig[ChainKeys.STELLAR_MAINNET];
const STELLAR_ACCOUNT = 'GBSNQBUTNQVW2LSEPL65M4HNFSHMGBNJSU7NVJMQZGSUZAHG4GPT5LZD';
const STELLAR_MUXED = 'MBSNQBUTNQVW2LSEPL65M4HNFSHMGBNJSU7NVJMQZGSUZAHG4GPT4AAAAAAAAAAAAA6D4';
const STELLAR_CONTRACT = 'CBSNQBUTNQVW2LSEPL65M4HNFSHMGBNJSU7NVJMQZGSUZAHG4GPT4P42';
const STELLAR_POOL = 'LBSNQBUTNQVW2LSEPL65M4HNFSHMGBNJSU7NVJMQZGSUZAHG4GPT4WWX';
const usdc = stellar.trustlineConfigs.find(config => config.assetCode === 'USDC');
if (!usdc) throw new Error('The Stellar config lists no USDC trustline');
const XLM = { asset_type: 'native', balance: '12.5000000' };
const usdcLine = (line: Record<string, unknown>): Record<string, unknown> => ({
  asset_type: 'credit_alphanum4',
  asset_code: usdc.assetCode,
  asset_issuer: usdc.assetIssuer,
  balance: '10.0000000',
  limit: '100.0000000',
  is_authorized: true,
  ...line,
});
const stellarAccount = (...balances: unknown[]): Reply => ok({ id: STELLAR_ACCOUNT, balances });
const notFound: Reply = { status: 404, json: { type: 'https://stellar.org/horizon-errors/not_found', status: 404 } };

const stellarScenarios = within(
  { chainKey: ChainKeys.STELLAR_MAINNET, recipient: STELLAR_ACCOUNT, amount: 1_0000000n },
  [
    { name: 'a contract needs no account', recipient: STELLAR_CONTRACT, token: usdc.contractId, reply: never },
    {
      name: 'the legacy bnUSD token needs no account',
      recipient: STELLAR_ACCOUNT,
      token: stellar.supportedTokens.legacybnUSD.address,
      reply: never,
    },
    {
      name: 'XLM to an account that exists',
      recipient: STELLAR_ACCOUNT,
      token: stellar.nativeToken,
      reply: () => stellarAccount(XLM),
    },
    {
      name: 'XLM to an account that does not exist',
      recipient: STELLAR_ACCOUNT,
      token: stellar.nativeToken,
      reply: () => notFound,
    },
    {
      name: 'a token to an account that does not exist',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId,
      reply: () => notFound,
    },
    {
      name: 'a token with an authorized line and room',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId,
      reply: () => stellarAccount(XLM, usdcLine({})),
    },
    {
      name: 'a token whose line is written in another case',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId.toLowerCase(),
      reply: () =>
        stellarAccount(
          usdcLine({ asset_code: usdc.assetCode.toLowerCase(), asset_issuer: usdc.assetIssuer.toLowerCase() }),
        ),
    },
    {
      name: 'a token without a line',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId,
      reply: () => stellarAccount(XLM),
    },
    {
      name: 'a token whose line is for another issuer',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId,
      reply: () => stellarAccount(usdcLine({ asset_issuer: STELLAR_ACCOUNT })),
    },
    {
      name: 'a token whose line is not authorized',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId,
      reply: () => stellarAccount(usdcLine({ is_authorized: false })),
    },
    {
      name: 'a token whose line has exactly the room',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId,
      amount: 900_000_000n,
      reply: () => stellarAccount(usdcLine({})),
    },
    {
      name: 'a token whose line lacks one stroop of room',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId,
      amount: 900_000_001n,
      reply: () => stellarAccount(usdcLine({})),
    },
    {
      name: 'a token whose line has room for the amount but not for the most a fill can deliver',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId,
      amount: 1n,
      maxAmount: 900_000_001n,
      reply: () => stellarAccount(usdcLine({})),
    },
    {
      name: 'a muxed account is read as its base account',
      recipient: STELLAR_MUXED,
      token: usdc.contractId,
      reply: () => stellarAccount(usdcLine({})),
    },
    {
      name: 'a liquidity pool id is asked for as an account',
      recipient: STELLAR_POOL,
      token: usdc.contractId,
      reply: () => ({ status: 400, json: { status: 400 } }),
    },
    {
      name: 'Horizon answers 500',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId,
      reply: () => ({ status: 500, json: {} }),
    },
    {
      name: 'Horizon answers 429',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId,
      reply: () => ({ status: 429, json: {} }),
    },
    {
      name: 'Horizon cannot be reached',
      recipient: STELLAR_ACCOUNT,
      token: usdc.contractId,
      reply: () => ({ fails: 'fetch failed' }),
    },
    { name: 'a token without trustline config', recipient: STELLAR_ACCOUNT, token: STELLAR_CONTRACT, reply: never },
  ],
);

// --- NEAR --------------------------------------------------------------------------------------------------------
const near = spokeChainConfig[ChainKeys.NEAR_MAINNET];
const NEAR_TOKEN = near.supportedTokens.bnUSD.address;
const viewResult = (value: unknown): Reply =>
  ok({
    jsonrpc: '2.0',
    id: '1',
    result: {
      result: [...new TextEncoder().encode(JSON.stringify(value))],
      logs: [],
      block_height: 1,
      block_hash: 'h',
    },
  });
const registered = viewResult({ total: '1250000000000000000000', available: '0' });

const nearScenarios = within({ chainKey: ChainKeys.NEAR_MAINNET, recipient: 'alice.near', amount: 1n }, [
  { name: 'native NEAR needs no registration', token: near.nativeToken, reply: never },
  { name: 'a registered account', token: NEAR_TOKEN, reply: () => registered },
  { name: 'an account without registration', token: NEAR_TOKEN, reply: () => viewResult(null) },
  {
    name: 'an empty view result',
    token: NEAR_TOKEN,
    reply: () => ok({ jsonrpc: '2.0', id: '1', result: { result: [], logs: [] } }),
  },
  {
    name: 'a view result that is not JSON',
    token: NEAR_TOKEN,
    reply: () => ok({ jsonrpc: '2.0', id: '1', result: { result: [110, 111], logs: [] } }),
  },
  {
    name: 'a node that answers 500 twice',
    token: NEAR_TOKEN,
    reply: (_sent, nth) => (nth <= 2 ? { status: 500 } : registered),
  },
  {
    name: 'a node that answers 503 then 408',
    token: NEAR_TOKEN,
    reply: (_sent, nth) => (nth === 1 ? { status: 503 } : nth === 2 ? { status: 408 } : registered),
  },
  { name: 'a node that always answers 500', token: NEAR_TOKEN, reply: () => ({ status: 500 }) },
  { name: 'a node that answers 429', token: NEAR_TOKEN, reply: () => ({ status: 429, json: { error: 'slow down' } }) },
  { name: 'a node that answers 502', token: NEAR_TOKEN, reply: () => ({ status: 502 }) },
  {
    name: 'a node that cannot be reached, as Node reports it',
    token: NEAR_TOKEN,
    reply: () => ({ fails: 'fetch failed' }),
  },
  {
    name: 'a node that cannot be reached, as a browser reports it',
    token: NEAR_TOKEN,
    reply: (_sent, nth) => (nth <= 3 ? { fails: 'Failed to fetch' } : registered),
  },
  {
    name: 'a token contract that does not exist',
    token: NEAR_TOKEN,
    reply: () =>
      ok({
        jsonrpc: '2.0',
        id: '1',
        error: {
          name: 'HANDLER_ERROR',
          cause: {
            name: 'UNKNOWN_ACCOUNT',
            info: { requested_account_id: NEAR_TOKEN, block_height: 1, block_hash: 'h' },
          },
          code: -32000,
          message: 'Server error',
        },
      }),
  },
  {
    name: 'a view call that fails in the contract',
    token: NEAR_TOKEN,
    reply: () =>
      ok({
        jsonrpc: '2.0',
        id: '1',
        result: {
          error: 'wasm execution failed with error: MethodResolveError(MethodNotFound)',
          logs: [],
          block_height: 1,
          block_hash: 'h',
        },
      }),
  },
  { name: 'an answer with neither result nor error', token: NEAR_TOKEN, reply: () => ok({ jsonrpc: '2.0', id: '1' }) },
]);

// --- Hedera ------------------------------------------------------------------------------------------------------
const hedera = spokeChainConfig[ChainKeys.HEDERA_MAINNET];
const HEDERA_ACCOUNT = '0x1468d3529032106291433B7e9e3026dF1Ff78F31';
const HTS_TOKEN = hedera.supportedTokens.USDC.address;
const HTS_ID = `0.0.${BigInt(HTS_TOKEN)}`;
const mirror =
  (account: Reply, relationship?: Record<string, unknown>) =>
  (sent: Sent): Reply =>
    sent.url.includes('/tokens?')
      ? ok({ tokens: relationship ? [{ token_id: HTS_ID, ...relationship }] : [] })
      : account;
const hederaAccount = ok({ account: '0.0.1234', deleted: false });

const hederaScenarios = within({ chainKey: ChainKeys.HEDERA_MAINNET, recipient: HEDERA_ACCOUNT, amount: 1n }, [
  { name: 'HBAR needs no association', token: hedera.nativeToken, reply: never },
  {
    name: 'an associated account',
    token: HTS_TOKEN,
    reply: mirror(hederaAccount, { freeze_status: 'UNFROZEN', kyc_status: 'GRANTED' }),
  },
  {
    name: 'an associated account, token written in upper case',
    token: HTS_TOKEN.toUpperCase().replace('0X', '0x'),
    reply: mirror(hederaAccount, {}),
  },
  { name: 'an address without a Hedera account', token: HTS_TOKEN, reply: mirror({ status: 404, json: {} }) },
  { name: 'a deleted account', token: HTS_TOKEN, reply: mirror(ok({ account: '0.0.1234', deleted: true }), {}) },
  { name: 'an account without the association', token: HTS_TOKEN, reply: mirror(hederaAccount) },
  {
    name: 'an account whose relationships read 404',
    token: HTS_TOKEN,
    reply: sent => (sent.url.includes('/tokens?') ? { status: 404, json: {} } : hederaAccount),
  },
  {
    name: 'a frozen account',
    token: HTS_TOKEN,
    reply: mirror(hederaAccount, { freeze_status: 'FROZEN', kyc_status: 'GRANTED' }),
  },
  {
    name: 'an account without the KYC grant',
    token: HTS_TOKEN,
    reply: mirror(hederaAccount, { freeze_status: 'UNFROZEN', kyc_status: 'REVOKED' }),
  },
  {
    name: 'a frozen account without the KYC grant',
    token: HTS_TOKEN,
    reply: mirror(hederaAccount, { freeze_status: 'FROZEN', kyc_status: 'REVOKED' }),
  },
  { name: 'the mirror node answers 500', token: HTS_TOKEN, reply: () => ({ status: 500, json: {} }) },
  { name: 'the mirror node cannot be reached', token: HTS_TOKEN, reply: () => ({ fails: 'fetch failed' }) },
  { name: 'a token outside the Hedera list', token: '0x00000000000000000000000000000000000fffff', reply: never },
]);

// --- XRP ---------------------------------------------------------------------------------------------------------
const xrp = spokeChainConfig[ChainKeys.XRP_MAINNET];
const XRP_ACCOUNT = 'rPiikwT6MzwhgtPuF6wzNBP42FSMiBugpv';
const RLUSD = xrp.supportedTokens.RLUSD;
const RLUSD_CURRENCY = '524C555344000000000000000000000000000000';
const MULTI = xrp.supportedTokens.NVDA;
const [MULTI_CURRENCY = '', MULTI_ISSUER = ''] = MULTI.address.split(':');
const REQUIRE_DEST_TAG = 0x00020000;
const DEPOSIT_AUTH = 0x01000000;
const REQUIRE_AUTH = 0x00040000;
const GLOBAL_FREEZE = 0x00400000;
const DEEP_FREEZE_LOW = 0x02000000;

type Ledger = {
  account?: { Flags?: number } | 'missing';
  issuer?: { Flags?: number; TransferRate?: number } | 'missing';
  line?: { balance: string; limit: string; peer_authorized?: boolean; currency?: string; account?: string };
  state?: { Flags?: number } | 'missing';
  reserveBase?: number;
};
const rippled = (result: unknown): Reply => ok({ result });

const RippledCall = v.object({ method: v.string(), params: v.tuple([v.object({ account: v.optional(v.string()) })]) });

/** The method a rippled request names and the account it asks about. */
function rippledCall(sent: Sent): { method: string; account?: string } {
  const { method, params } = v.parse(RippledCall, sent.body);
  return { method, account: params[0].account };
}
const missing = (error: string): Reply => rippled({ error, error_message: 'not found', status: 'error' });

function ledger(state: Ledger, token: string = RLUSD.address, currency = RLUSD_CURRENCY) {
  const issuer = token.includes(':') ? token.slice(token.indexOf(':') + 1) : token;
  return (sent: Sent): Reply => {
    const { method, account } = rippledCall(sent);
    if (method === 'server_state')
      return rippled({ state: { validated_ledger: { reserve_base: state.reserveBase ?? 1_000_000 } } });
    if (method === 'account_info') {
      const root = account === issuer ? (state.issuer ?? {}) : (state.account ?? {});
      return root === 'missing' ? missing('actNotFound') : rippled({ account_data: root });
    }
    if (method === 'account_lines') {
      if (state.account === 'missing') return missing('actNotFound');
      return rippled({ lines: state.line ? [{ currency, account: issuer, ...state.line }] : [] });
    }
    if (method === 'ledger_entry') {
      if (state.state === 'missing' || (!state.line && !state.state)) return missing('entryNotFound');
      return rippled({ node: { Flags: 0, LowLimit: { issuer: XRP_ACCOUNT }, ...state.state } });
    }
    return { status: 500 };
  };
}
const line = { balance: '10', limit: '100' };

const xrpScenarios = within({ chainKey: ChainKeys.XRP_MAINNET, recipient: XRP_ACCOUNT, amount: 10_000_000n }, [
  { name: 'XRP to an account that exists', token: xrp.nativeToken, reply: ledger({}) },
  {
    name: 'XRP that funds a new account',
    token: xrp.nativeToken,
    amount: 1_000_000n,
    reply: ledger({ account: 'missing' }),
  },
  {
    name: 'XRP below the reserve to a new account',
    token: xrp.nativeToken,
    amount: 999_999n,
    reply: ledger({ account: 'missing' }),
  },
  {
    name: 'XRP to an account that requires a destination tag',
    token: xrp.nativeToken,
    reply: ledger({ account: { Flags: REQUIRE_DEST_TAG } }),
  },
  {
    name: 'XRP to an account with deposit authorization',
    token: xrp.nativeToken,
    reply: ledger({ account: { Flags: DEPOSIT_AUTH } }),
  },
  {
    name: 'XRP to an account with both flags',
    token: xrp.nativeToken,
    reply: ledger({ account: { Flags: REQUIRE_DEST_TAG | DEPOSIT_AUTH } }),
  },
  {
    name: 'a new account when the reserve cannot be read',
    token: xrp.nativeToken,
    reply: sent => (rippledCall(sent).method === 'server_state' ? rippled({ state: {} }) : missing('actNotFound')),
  },
  { name: 'a token with a line and room', token: RLUSD.address, reply: ledger({ line }) },
  { name: 'a token to an account that does not exist', token: RLUSD.address, reply: ledger({ account: 'missing' }) },
  {
    name: 'a token to an account that requires a destination tag',
    token: RLUSD.address,
    reply: ledger({ account: { Flags: REQUIRE_DEST_TAG }, line }),
  },
  {
    name: 'a token frozen by its issuer',
    token: RLUSD.address,
    reply: ledger({ issuer: { Flags: GLOBAL_FREEZE }, line }),
  },
  {
    name: 'a token with an issuer transfer fee',
    token: RLUSD.address,
    reply: ledger({ issuer: { TransferRate: 1_002_000_000 }, line }),
  },
  {
    name: 'a token whose transfer rate means no fee',
    token: RLUSD.address,
    reply: ledger({ issuer: { TransferRate: 1_000_000_000 }, line }),
  },
  {
    name: 'a token whose issuer has not authorized the line',
    token: RLUSD.address,
    reply: ledger({ issuer: { Flags: REQUIRE_AUTH }, line }),
  },
  {
    name: 'a token whose issuer requires authorization and no line exists',
    token: RLUSD.address,
    reply: ledger({ issuer: { Flags: REQUIRE_AUTH } }),
  },
  {
    name: 'a token whose issuer has authorized the line',
    token: RLUSD.address,
    reply: ledger({ issuer: { Flags: REQUIRE_AUTH }, line: { ...line, peer_authorized: true } }),
  },
  { name: 'a token without a line', token: RLUSD.address, reply: ledger({}) },
  {
    name: 'a token whose line is listed but its ledger entry is gone',
    token: RLUSD.address,
    reply: ledger({ line, state: 'missing' }),
  },
  {
    name: 'a token whose line is for another currency',
    token: RLUSD.address,
    reply: ledger({ line: { ...line, currency: 'USD' }, state: {} }),
  },
  {
    name: 'a token whose line is deep-frozen',
    token: RLUSD.address,
    reply: ledger({ line, state: { Flags: DEEP_FREEZE_LOW } }),
  },
  {
    name: 'a token whose line has exactly the room',
    token: RLUSD.address,
    amount: 90_000_000n,
    reply: ledger({ line }),
  },
  {
    name: 'a token whose line lacks the smallest unit of room',
    token: RLUSD.address,
    amount: 90_000_001n,
    reply: ledger({ line }),
  },
  {
    name: 'a token whose line has room for the amount but not for the most a fill can deliver',
    token: RLUSD.address,
    amount: 1n,
    maxAmount: 90_000_001n,
    reply: ledger({ line }),
  },
  {
    name: 'a token whose issuer account cannot be found',
    token: RLUSD.address,
    reply: ledger({ issuer: 'missing', line }),
  },
  { name: 'a token released to its issuer', token: RLUSD.address, recipient: RLUSD.address, reply: ledger({}) },
  {
    name: 'a token named by currency and issuer',
    token: MULTI.address,
    reply: ledger({ line }, MULTI.address, MULTI_CURRENCY),
  },
  {
    name: 'a token named by currency and issuer, released to the issuer',
    token: MULTI.address,
    recipient: MULTI_ISSUER,
    reply: ledger({}, MULTI.address, MULTI_CURRENCY),
  },
  { name: 'rippled answers 500', token: RLUSD.address, reply: () => ({ status: 500 }) },
  { name: 'rippled answers without a result', token: RLUSD.address, reply: () => ok({}) },
  {
    name: 'rippled reports another error',
    token: RLUSD.address,
    reply: () => rippled({ error: 'tooBusy', error_message: 'slow down' }),
  },
  { name: 'rippled cannot be reached', token: RLUSD.address, reply: () => ({ fails: 'fetch failed' }) },
  { name: 'a token outside the XRPL list', token: XRP_ACCOUNT, reply: never },
]);

// --- A chain type without a recipient check ----------------------------------------------------------------------
const uncheckedScenarios = within({ chainKey: ChainKeys.ARBITRUM_MAINNET, recipient: HEDERA_ACCOUNT, amount: 1n }, [
  {
    name: 'an EVM chain',
    chainKey: ChainKeys.ARBITRUM_MAINNET,
    recipient: HEDERA_ACCOUNT,
    token: HEDERA_ACCOUNT,
    reply: never,
  },
  {
    name: 'Solana',
    chainKey: ChainKeys.SOLANA_MAINNET,
    recipient: 'So11111111111111111111111111111111111111112',
    token: 'So11111111111111111111111111111111111111112',
    reply: never,
  },
  { name: 'Sui', chainKey: ChainKeys.SUI_MAINNET, recipient: '0x2', token: '0x2::sui::SUI', reply: never },
  {
    name: 'Tron',
    chainKey: ChainKeys.TRON_MAINNET,
    recipient: 'TJS8Fe3dcXVVm5oNYXL6T5kTUwW5QioeFM',
    token: 'TJS8Fe3dcXVVm5oNYXL6T5kTUwW5QioeFM',
    reply: never,
  },
]);

const groups: Array<{ chain: string; scenarios: Scenario[]; recorded: Record<string, unknown> }> = [
  { chain: 'stellar', scenarios: stellarScenarios, recorded: fixture.checks.stellar },
  { chain: 'near', scenarios: nearScenarios, recorded: fixture.checks.near },
  { chain: 'hedera', scenarios: hederaScenarios, recorded: fixture.checks.hedera },
  { chain: 'xrp', scenarios: xrpScenarios, recorded: fixture.checks.xrp },
  { chain: 'unchecked', scenarios: uncheckedScenarios, recorded: fixture.checks.unchecked },
];

describe('recipient checks send the recorded requests and give the recorded answer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('covers every recorded chain and no other', () => {
    expect(groups.map(group => group.chain)).toEqual(Object.keys(fixture.checks));
  });

  for (const { chain, scenarios, recorded } of groups) {
    it(`${chain}: covers every recorded scenario and no other`, () => {
      expect(scenarios.map(scenario => scenario.name)).toEqual(Object.keys(recorded));
    });

    for (const scenario of scenarios) {
      it(`${chain}: ${scenario.name}`, async () => {
        expect(await run(scenario)).toEqual(recorded[scenario.name]);
      });
    }
  }
});
