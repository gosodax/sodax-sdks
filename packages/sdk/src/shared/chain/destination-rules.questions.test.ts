// Pins the three rules about a chain that is only paid out on: the refund address check, the token comparison
// of the production solver check, and the quote bound of an XRPL issued-token payout.
// Re-record with RECORD_QUESTIONS_FIXTURE=1 only when a change in behaviour is intended.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CHAIN_KEYS, ChainKeys, type SpokeChainKey, spokeChainConfig } from '@sodax/types';
import { describe, expect, it, vi } from 'vitest';
import {
  chainTypeOf,
  printable,
  type Recorded,
  recordChainQuestions,
  sampleAddress,
  tokenOf,
  untyped,
} from '../../test-utils/recordChainQuestions.js';
import { Sodax } from '../../Sodax.js';
import parity from '../utils/conversion-parity.fixture.json' with { type: 'json' };
import { assertProductionSwapRoute } from '../utils/shared-utils.js';
import recorded from './destination-rules.questions.fixture.json' with { type: 'json' };
import { chains, features } from '../../all.js';

const FIXTURE_PATH = fileURLToPath(new URL('./destination-rules.questions.fixture.json', import.meta.url));
const PRODUCTION_SOLVER = 'https://api.sodax.com/v1/intent';
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const EVM_ADDRESS = sampleAddress(ChainKeys.ARBITRUM_MAINNET);

const sodax = new Sodax({ chains, features });
const { ask, log } = recordChainQuestions(sodax);

let quote: unknown;
vi.spyOn(sodax.swaps, 'getQuote').mockImplementation(async request => {
  log(`swaps.getQuote(${printable(request)})`);
  return untyped(quote);
});
vi.spyOn(sodax.leverageYield, 'getQuote').mockImplementation(async request => {
  log(`leverageYield.getQuote(${printable(request)})`);
  return untyped(quote);
});
// Both recipient checks come after the rules, so a refusal there ends the recording before any deposit is built.
let recipientReady = true;
vi.spyOn(sodax.spoke, 'checkReleaseRecipient').mockImplementation(async params => {
  log(`spoke.checkReleaseRecipient(${params.chainKey}, ${params.token}, ${params.amount}n, ${params.maxAmount}n)`);
  if (recipientReady) return { ready: true };
  return untyped({ ready: false, reason: 'recording-ends', message: 'the recording ends at the recipient check' });
});
vi.spyOn(sodax.spoke, 'assertReleaseRecipientReady').mockImplementation(async params => {
  log(
    `spoke.assertReleaseRecipientReady(${params.chainKey}, ${params.token}, ${params.amount}n, ${params.maxAmount}n)`,
  );
  throw new Error('the recording ends at the recipient check');
});

/** Another valid address of the chain's type than the one used as sender. */
function otherAddress(chainKey: SpokeChainKey): string | undefined {
  const sender = sampleAddress(chainKey);
  return parity.addresses.find(
    candidate =>
      chainTypeOf(candidate.chainKey) === chainTypeOf(chainKey) &&
      'result' in candidate.encodeAddress &&
      candidate.address !== sender,
  )?.address;
}

const swapOf = (srcChainKey: SpokeChainKey, dstChainKey: SpokeChainKey, outputToken: string, extra: object = {}) => ({
  inputToken: tokenOf(srcChainKey, 'bnUSD'),
  outputToken,
  inputAmount: 10n ** 18n,
  minOutputAmount: 10n ** 6n,
  deadline: 1n,
  allowPartialFill: false,
  srcChainKey,
  dstChainKey,
  srcAddress: sampleAddress(srcChainKey),
  dstAddress: sampleAddress(dstChainKey),
  solver: ZERO_ADDRESS,
  data: '0x',
  ...extra,
});

async function refundAddressRule(): Promise<Record<string, Recorded>> {
  const byQuestion: Record<string, Recorded> = {};
  for (const chainKey of CHAIN_KEYS) {
    const sender = sampleAddress(chainKey);
    const candidates: Record<string, string | undefined> = {
      'another address of the chain': otherAddress(chainKey),
      'the sender': sender,
      'the sender in lower case': sender.toLowerCase(),
      'an EVM address': EVM_ADDRESS,
      'an EVM address in lower case': EVM_ADDRESS.toLowerCase(),
      'the zero EVM address': ZERO_ADDRESS,
      'no address': 'not-an-address',
    };
    for (const [name, refundAddress] of Object.entries(candidates)) {
      if (refundAddress === undefined) continue;
      const params = {
        inputToken: spokeChainConfig[chainKey].nativeToken,
        outputToken: tokenOf(ChainKeys.SONIC_MAINNET, 'bnUSD'),
        inputAmount: 1000n,
        minOutputAmount: 1n,
        deadline: 1n,
        allowPartialFill: false,
        srcChainKey: chainKey,
        dstChainKey: ChainKeys.SONIC_MAINNET,
        srcAddress: sender,
        dstAddress: sampleAddress(ChainKeys.SONIC_MAINNET),
        refundAddress,
        solver: ZERO_ADDRESS,
        data: '0x',
      };
      byQuestion[`${chainKey}: ${name}`] = await ask({}, () => sodax.swaps.isAllowanceValid(untyped({ params })));
    }
  }
  return byQuestion;
}

async function tokenComparison(): Promise<Record<string, Recorded>> {
  const byQuestion: Record<string, Recorded> = {};
  for (const chainKey of CHAIN_KEYS) {
    const tokens = Object.values(spokeChainConfig[chainKey].supportedTokens).slice(0, 3);
    for (const token of tokens) {
      const spellings = {
        'as listed': token.address,
        'lower case': token.address.toLowerCase(),
        'upper case': token.address.toUpperCase(),
      };
      for (const [name, inputToken] of Object.entries(spellings)) {
        byQuestion[`${chainKey} ${token.symbol}, ${name}`] = await ask({}, () =>
          assertProductionSwapRoute(PRODUCTION_SOLVER, {
            srcChainKey: chainKey,
            dstChainKey: ChainKeys.SONIC_MAINNET,
            inputToken,
            outputToken: tokenOf(ChainKeys.SONIC_MAINNET, 'bnUSD'),
          }),
        );
      }
    }
  }
  return byQuestion;
}

async function issuedTokenBound(): Promise<Record<string, Recorded>> {
  const xrp = ChainKeys.XRP_MAINNET;
  const native = spokeChainConfig[xrp].nativeToken;
  const issued = Object.values(spokeChainConfig[xrp].supportedTokens).find(token => token.address !== native);
  if (!issued) throw new Error('no issued token on the XRP Ledger');
  const quotes: Record<string, unknown> = {
    'no quote': { ok: false, error: new Error('no quote') },
    'a zero quote': { ok: true, value: { quoted_amount: 0n } },
    'a quote above twice the minimum': { ok: true, value: { quoted_amount: 2n * 10n ** 6n + 1n } },
    'a quote of twice the minimum': { ok: true, value: { quoted_amount: 2n * 10n ** 6n } },
  };
  const destinations: Record<string, [SpokeChainKey, string]> = {
    'an issued token on the XRP Ledger': [xrp, issued.address],
    'XRP on the XRP Ledger': [xrp, native],
    'a token on another chain': [ChainKeys.SOLANA_MAINNET, tokenOf(ChainKeys.SOLANA_MAINNET, 'bnUSD')],
  };
  const byQuestion: Record<string, Recorded> = {};
  recipientReady = false;
  for (const [destination, [dstChainKey, outputToken]] of Object.entries(destinations)) {
    for (const [name, answer] of Object.entries(quotes)) {
      const params = swapOf(ChainKeys.ARBITRUM_MAINNET, dstChainKey, outputToken);
      quote = answer;
      byQuestion[`swaps.createIntent to ${destination}, ${name}`] = await ask({}, () =>
        sodax.swaps.createIntent(untyped({ params, raw: true })),
      );
      byQuestion[`leverageYield.createVaultIntent to ${destination}, ${name}`] = await ask({}, () =>
        sodax.leverageYield.createVaultIntent(untyped({ params, raw: true })),
      );
    }
  }
  return byQuestion;
}

async function record(): Promise<Record<string, Record<string, Recorded>>> {
  return {
    'refund address': await refundAddressRule(),
    'token comparison of the production solver check': await tokenComparison(),
    'quote bound of an XRPL issued-token payout': await issuedTokenBound(),
  };
}

describe('rules about a chain that is only paid out on', () => {
  it('answers as recorded', async () => {
    const trace = await record();
    if (process.env.RECORD_QUESTIONS_FIXTURE) writeFileSync(FIXTURE_PATH, `${JSON.stringify(trace, null, 2)}\n`);
    else expect(trace).toEqual(recorded);
  });

  it('records every rule', () => {
    for (const rule of Object.values(recorded)) expect(Object.keys(rule).length).toBeGreaterThan(0);
    expect(Object.keys(recorded)).toHaveLength(3);
  });
});
