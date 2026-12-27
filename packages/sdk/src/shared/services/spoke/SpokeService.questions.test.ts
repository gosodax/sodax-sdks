/**
 * Pins what `SpokeService` answers, per chain key, to the questions shared and feature code asks about a chain:
 * approval, confirmation before relay and withdrawal limits. Recorded before those answers moved onto the chain
 * contract. Record it again only for a deliberate behaviour change:
 * `RECORD_QUESTIONS_FIXTURE=1 npx vitest run src/shared/services/spoke/SpokeService.questions.test.ts`
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { CHAIN_KEYS, type SpokeChainKey } from '@sodax/types';
import {
  chainKeyOf,
  chainTypeOf,
  nativeTokenOf,
  type Recorded,
  recordChainQuestions,
  SPENDER,
  sampleAddress,
  type Scenario,
  UNKNOWN_CHAIN_KEY,
  untyped,
} from '../../../test-utils/recordChainQuestions.js';
import { Sodax } from '../../../Sodax.js';
import recorded from './SpokeService.questions.fixture.json' with { type: 'json' };
import { chains, features } from '../../../all.js';

const FIXTURE_PATH = fileURLToPath(new URL('./SpokeService.questions.fixture.json', import.meta.url));

const sodax = new Sodax({ chains, features });
const spoke = sodax.spoke;
const { ask } = recordChainQuestions(sodax);

function questions(chainKey: string): Record<string, { run: () => unknown } & Scenario> {
  const owner = sampleAddress(chainKey);
  const grant = { srcChainKey: chainKey, token: nativeTokenOf(chainKey), amount: 1_000n, owner };
  const walletProvider = { chainType: chainTypeOf(chainKey) };
  const receipt = { chainKey, txHash: '0xabc' };

  const on =
    (run: (params: never) => unknown) =>
    (params: object, flags: Scenario = {}) => ({ run: () => run(untyped(params)), ...flags });
  const isAllowanceValid = on(params => spoke.isAllowanceValid(params));
  const approve = on(params => spoke.approve(params));
  const buildApproveTxs = on(params => spoke.buildApproveTxs(params));
  const verifyTxHash = on(params => spoke.verifyTxHash(params));

  return {
    isAllowanceValid: isAllowanceValid(grant),
    'isAllowanceValid, spender given': isAllowanceValid({ ...grant, spender: SPENDER }),
    'isAllowanceValid, service fails': isAllowanceValid({ ...grant, spender: SPENDER }, { serviceFails: true }),
    'approve raw': approve({ ...grant, spender: SPENDER, raw: true }),
    'approve signed': approve({ ...grant, spender: SPENDER, raw: false, walletProvider }),
    'approve signed, reset first': approve(
      { ...grant, spender: SPENDER, raw: false, walletProvider },
      { resetFirst: true },
    ),
    'approve signed, reset not confirmed': approve(
      { ...grant, spender: SPENDER, raw: false, walletProvider },
      { resetFirst: true, receipt: 'failure' },
    ),
    'approve signed, wallet of another chain type': approve({
      ...grant,
      spender: SPENDER,
      raw: false,
      walletProvider: { chainType: 'OTHER' },
    }),
    'approve raw, service fails': approve({ ...grant, spender: SPENDER, raw: true }, { serviceFails: true }),
    buildApproveTxs: buildApproveTxs({ ...grant, spender: SPENDER, raw: true }),
    'buildApproveTxs, reset first': buildApproveTxs({ ...grant, spender: SPENDER, raw: true }, { resetFirst: true }),
    'buildApproveTxs, service fails': buildApproveTxs(
      { ...grant, spender: SPENDER, raw: true },
      { serviceFails: true },
    ),
    verifyTxHash: verifyTxHash(receipt),
    'verifyTxHash, transaction failed': verifyTxHash(receipt, { receipt: 'failure' }),
    'verifyTxHash, receipt unreadable': verifyTxHash(receipt, { receipt: 'unreadable' }),
    'verifyTxHash, service fails': verifyTxHash(receipt, { serviceFails: true }),
    getLimit: on(() => spoke.getLimit(nativeTokenOf(chainKey), chainKeyOf(chainKey)))({}),
    'getLimit, service fails': on(() => spoke.getLimit(nativeTokenOf(chainKey), chainKeyOf(chainKey)))(
      {},
      { serviceFails: true },
    ),
    getAvailable: on(() => spoke.getAvailable(nativeTokenOf(chainKey), chainKeyOf(chainKey)))({}),
    'getAvailable, service fails': on(() => spoke.getAvailable(nativeTokenOf(chainKey), chainKeyOf(chainKey)))(
      {},
      { serviceFails: true },
    ),
  };
}

async function record(): Promise<Record<string, Record<string, Recorded>>> {
  const trace: Record<string, Record<string, Recorded>> = {};
  for (const chainKey of [...CHAIN_KEYS, UNKNOWN_CHAIN_KEY]) {
    const byQuestion: Record<string, Recorded> = {};
    for (const [name, { run, ...flags }] of Object.entries(questions(chainKey))) {
      byQuestion[name] = await ask(flags, run);
    }
    trace[chainKey] = byQuestion;
  }
  return trace;
}

describe('SpokeService answers the questions about a chain', () => {
  it('asks the same chain service the same thing and returns the same result as recorded', async () => {
    const logger = vi.spyOn(sodax.config.logger, 'warn').mockImplementation(() => {});
    const trace = await record();
    logger.mockRestore();
    if (process.env.RECORD_QUESTIONS_FIXTURE) writeFileSync(FIXTURE_PATH, `${JSON.stringify(trace, null, 2)}\n`);
    else expect(trace).toEqual(recorded);
  });

  it('covers every chain key', () => {
    const keys: readonly SpokeChainKey[] = CHAIN_KEYS;
    expect(Object.keys(recorded)).toEqual([...keys, UNKNOWN_CHAIN_KEY]);
  });
});
