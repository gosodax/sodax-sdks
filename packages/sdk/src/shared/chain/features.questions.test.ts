// Pins which chain every feature asks about approval, with which token, owner and spender, and what it returns.
// The doubles sit below the spoke service, so the recording stays valid when the code between moves.
// Re-record with RECORD_QUESTIONS_FIXTURE=1 only when a change in behaviour is intended.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ChainKeys, type SpokeChainKey, spokeChainConfig } from '@sodax/types';
import { describe, expect, it, vi } from 'vitest';
import {
  chainTypeOf,
  printable,
  type Recorded,
  recordChainQuestions,
  sampleAddress,
  type Scenario,
  tokenOf,
  untyped,
} from '../../test-utils/recordChainQuestions.js';
import { Sodax } from '../../Sodax.js';
import recorded from './features.questions.fixture.json' with { type: 'json' };
import { chains, features } from '../../all.js';

const FIXTURE_PATH = fileURLToPath(new URL('./features.questions.fixture.json', import.meta.url));

/** A hub, an EVM spoke, a Stellar and one other source. */
const SOURCES: readonly SpokeChainKey[] = [
  ChainKeys.SONIC_MAINNET,
  ChainKeys.ARBITRUM_MAINNET,
  ChainKeys.STELLAR_MAINNET,
  ChainKeys.SOLANA_MAINNET,
];
const AMOUNT = 1000n;
const POOL_TOKEN = '0x5555555555555555555555555555555555555555';

const sodax = new Sodax({ chains, features });
const { ask, log } = recordChainQuestions(sodax);

vi.spyOn(sodax.spoke, 'checkReleaseRecipient').mockImplementation(async params => {
  log(`spoke.checkReleaseRecipient(${params.chainKey}, ${params.token}, ${params.amount}n)`);
  return { ready: true };
});

/** A wallet of `chainType` that confirms every transaction it is asked about. */
const walletOf = (chainType: string) => ({
  chainType,
  waitForTransactionReceipt: async (hash: string) => {
    log(`wallet.waitForTransactionReceipt(${hash})`);
    return { status: 'success' };
  },
});

/** An EVM wallet that can send one EIP-5792 batch; the batch it sends reverts, so nothing is relayed. */
const batchWalletOf = (chainType: string) => ({
  ...walletOf(chainType),
  getAtomicBatchSupport: async (chainId: number) => {
    log(`wallet.getAtomicBatchSupport(${chainId})`);
    return 'supported';
  },
  sendAtomicBatch: async (txs: unknown, options: unknown) => {
    log(`wallet.sendAtomicBatch(${printable(txs)}, ${printable(options)})`);
    return 'batch-1';
  },
  waitForBatch: async (batchId: string) => {
    log(`wallet.waitForBatch(${batchId})`);
    return { status: 'failure', statusCode: 500, atomic: true, receipts: [] };
  },
});

/** Stands in for a feature's own deposit: built unsigned it joins the batch, and signed it ends the recording. */
function depositOf(name: string) {
  return async (params: { raw?: boolean }) => {
    log(`${name}(${params.raw ? 'unsigned' : 'signed'})`);
    if (!params.raw) return { ok: false, error: new Error('the recording ends at the signed deposit') };
    return { ok: true, value: { tx: 'deposit tx', intent: {}, relayData: { address: '0x', payload: '0x' } } };
  };
}
vi.spyOn(sodax.swaps, 'createIntent').mockImplementation(untyped(depositOf('swaps.createIntent')));
vi.spyOn(sodax.bridge, 'createBridgeIntent').mockImplementation(untyped(depositOf('bridge.createBridgeIntent')));
vi.spyOn(sodax.leverageYield, 'createVaultIntent').mockImplementation(
  untyped(depositOf('leverageYield.createVaultIntent')),
);

type Question = Scenario & { run: () => unknown };

/** The approval path a feature would take and the one it takes, for a wallet that can batch. */
function withApproval(
  chainKey: SpokeChainKey,
  name: string,
  feature: { getApprovalStrategy: (params: never) => unknown },
  run: (params: never) => unknown,
  params: object,
): Record<string, Question> {
  const request = (): never => untyped({ params, walletProvider: batchWalletOf(chainTypeOf(chainKey)) });
  return {
    [`${name}.getApprovalStrategy`]: { run: () => feature.getApprovalStrategy(request()) },
    [`${name}.getApprovalStrategy, not granted`]: {
      notGranted: true,
      run: () => feature.getApprovalStrategy(request()),
    },
    [`${name} with approval, not granted`]: { notGranted: true, run: () => run(request()) },
    [`${name} with approval, not granted, reset first`]: {
      notGranted: true,
      resetFirst: true,
      run: () => run(request()),
    },
  };
}

/** An approval built unsigned. */
function approvals(name: string, approve: (mode: object) => unknown): Record<string, Question> {
  return {
    [`${name} raw`]: { run: () => approve({ raw: true }) },
    [`${name} raw, service fails`]: { serviceFails: true, run: () => approve({ raw: true }) },
  };
}

/** An approval signed by a wallet of the chain's type, and by one of another type. */
function signedApprovals(
  chainKey: SpokeChainKey,
  name: string,
  approve: (mode: object) => unknown,
): Record<string, Question> {
  return {
    [`${name} signed`]: { run: () => approve({ raw: false, walletProvider: walletOf(chainTypeOf(chainKey)) }) },
    [`${name} signed, reset first`]: {
      resetFirst: true,
      run: () => approve({ raw: false, walletProvider: walletOf(chainTypeOf(chainKey)) }),
    },
    [`${name} signed, wallet of another chain type`]: {
      run: () => approve({ raw: false, walletProvider: walletOf('OTHER') }),
    },
  };
}

function checks(name: string, check: () => unknown): Record<string, Question> {
  return {
    [name]: { run: check },
    [`${name}, service fails`]: { serviceFails: true, run: check },
  };
}

const moneyMarketToken = (chainKey: SpokeChainKey): string => {
  const token = Object.values(spokeChainConfig[chainKey].supportedTokens).find(candidate =>
    sodax.config.isMoneyMarketSupportedToken(chainKey, candidate.address),
  );
  if (!token) throw new Error(`no money market token on ${chainKey}`);
  return token.address;
};

function questions(srcChainKey: SpokeChainKey): Record<string, Question> {
  const srcAddress = sampleAddress(srcChainKey);
  const dstChainKey = srcChainKey === ChainKeys.SONIC_MAINNET ? ChainKeys.ARBITRUM_MAINNET : ChainKeys.SONIC_MAINNET;
  const dstAddress = sampleAddress(dstChainKey);
  const bnUSD = tokenOf(srcChainKey, 'bnUSD');

  const bridge = {
    srcAddress,
    srcChainKey,
    srcToken: bnUSD,
    amount: AMOUNT,
    dstChainKey,
    dstToken: tokenOf(dstChainKey, 'bnUSD'),
    recipient: dstAddress,
  };
  const assetDeposit = { srcChainKey, srcAddress, asset: bnUSD, amount: AMOUNT, poolToken: POOL_TOKEN };
  const funding = { srcChainKey, srcAddress, token: bnUSD, amount: AMOUNT };
  const migration = {
    srcAddress,
    srcChainKey,
    srcbnUSD: bnUSD,
    dstChainKey,
    dstbnUSD: tokenOf(dstChainKey, 'bnUSD'),
    amount: AMOUNT,
    dstAddress,
  };
  const swap = {
    inputToken: bnUSD,
    outputToken: tokenOf(dstChainKey, 'bnUSD'),
    inputAmount: AMOUNT,
    minOutputAmount: 1n,
    deadline: 0n,
    allowPartialFill: false,
    srcChainKey,
    dstChainKey,
    srcAddress,
    dstAddress,
    solver: '0x0000000000000000000000000000000000000000',
    data: '0x',
  };
  const moneyMarket = (action: string, to?: SpokeChainKey) => ({
    srcChainKey,
    srcAddress,
    token: moneyMarketToken(to ?? srcChainKey),
    amount: AMOUNT,
    action,
    ...(to ? { dstChainKey: to, dstAddress: sampleAddress(to) } : {}),
  });
  const staking = (action: string) => ({ srcChainKey, srcAddress, amount: AMOUNT, minReceive: 1n, action });

  const byQuestion: Record<string, Question> = {
    ...checks('bridge.isAllowanceValid', () => sodax.bridge.isAllowanceValid(untyped({ params: bridge }))),
    ...approvals('bridge.approve', mode => sodax.bridge.approve(untyped({ params: bridge, ...mode }))),
    ...signedApprovals(srcChainKey, 'bridge.approve', mode =>
      sodax.bridge.approve(untyped({ params: bridge, ...mode })),
    ),
    'bridge.buildApproveTxs': { run: () => sodax.bridge.buildApproveTxs(untyped({ params: bridge, raw: true })) },
    'bridge.buildApproveTxs, reset first': {
      resetFirst: true,
      run: () => sodax.bridge.buildApproveTxs(untyped({ params: bridge, raw: true })),
    },

    ...checks('dex.isAllowanceValid', () => sodax.dex.assetService.isAllowanceValid(untyped({ params: assetDeposit }))),
    ...approvals('dex.approve', mode => sodax.dex.assetService.approve(untyped({ params: assetDeposit, ...mode }))),
    ...signedApprovals(srcChainKey, 'dex.approve', mode =>
      sodax.dex.assetService.approve(untyped({ params: assetDeposit, ...mode })),
    ),

    ...checks('leverageYield.isPositionFundingAllowanceValid', () =>
      sodax.leverageYield.isPositionFundingAllowanceValid(funding),
    ),
    ...signedApprovals(srcChainKey, 'leverageYield.approvePositionFunding', mode =>
      sodax.leverageYield.approvePositionFunding(untyped({ ...funding, ...mode })),
    ),

    ...checks('swaps.isAllowanceValid', () => sodax.swaps.isAllowanceValid(untyped({ params: swap }))),
    ...approvals('swaps.approve', mode => sodax.swaps.approve(untyped({ params: swap, ...mode }))),
    ...signedApprovals(srcChainKey, 'swaps.approve', mode => sodax.swaps.approve(untyped({ params: swap, ...mode }))),
    'swaps.buildApproveTxs': { run: () => sodax.swaps.buildApproveTxs(untyped({ params: swap, raw: true })) },
    'swaps.buildApproveTxs, reset first': {
      resetFirst: true,
      run: () => sodax.swaps.buildApproveTxs(untyped({ params: swap, raw: true })),
    },
  };

  Object.assign(
    byQuestion,
    withApproval(srcChainKey, 'bridge', sodax.bridge, params => sodax.bridge.bridgeWithApproval(params), bridge),
    withApproval(srcChainKey, 'swaps', sodax.swaps, params => sodax.swaps.swapWithApproval(params), swap),
    withApproval(
      srcChainKey,
      'leverageYield',
      sodax.leverageYield,
      params => sodax.leverageYield.vaultSwapWithApproval(params),
      swap,
    ),
  );

  for (const action of ['migrate', 'revert']) {
    Object.assign(
      byQuestion,
      checks(`migration.isAllowanceValid ${action}`, () =>
        sodax.migration.isAllowanceValid(untyped(migration), untyped(action)),
      ),
      approvals(`migration.approve ${action}`, mode =>
        sodax.migration.approve(untyped({ params: migration, ...mode }), untyped(action)),
      ),
      signedApprovals(srcChainKey, `migration.approve ${action}`, mode =>
        sodax.migration.approve(untyped({ params: migration, ...mode }), untyped(action)),
      ),
    );
  }

  for (const action of ['supply', 'repay', 'borrow', 'withdraw']) {
    Object.assign(
      byQuestion,
      checks(`moneyMarket.isAllowanceValid ${action}`, () =>
        sodax.moneyMarket.isAllowanceValid(untyped({ params: moneyMarket(action) })),
      ),
      approvals(`moneyMarket.approve ${action}`, mode =>
        sodax.moneyMarket.approve(untyped({ params: moneyMarket(action), ...mode })),
      ),
      signedApprovals(srcChainKey, `moneyMarket.approve ${action}`, mode =>
        sodax.moneyMarket.approve(untyped({ params: moneyMarket(action), ...mode })),
      ),
    );
  }
  Object.assign(
    byQuestion,
    checks('moneyMarket.isAllowanceValid borrow, paid out on Stellar', () =>
      sodax.moneyMarket.isAllowanceValid(untyped({ params: moneyMarket('borrow', ChainKeys.STELLAR_MAINNET) })),
    ),
    approvals('moneyMarket.approve borrow, paid out on Stellar', mode =>
      sodax.moneyMarket.approve(untyped({ params: moneyMarket('borrow', ChainKeys.STELLAR_MAINNET), ...mode })),
    ),
  );

  for (const action of ['stake', 'unstake', 'instantUnstake', 'claim']) {
    Object.assign(
      byQuestion,
      checks(`staking.isAllowanceValid ${action}`, () =>
        sodax.staking.isAllowanceValid(untyped({ params: staking(action) })),
      ),
      approvals(`staking.approve ${action}`, mode =>
        sodax.staking.approve(untyped({ params: staking(action), ...mode })),
      ),
      signedApprovals(srcChainKey, `staking.approve ${action}`, mode =>
        sodax.staking.approve(untyped({ params: staking(action), ...mode })),
      ),
    );
  }
  return byQuestion;
}

async function record(): Promise<Record<string, Record<string, Recorded>>> {
  const trace: Record<string, Record<string, Recorded>> = {};
  for (const chainKey of SOURCES) {
    const byQuestion: Record<string, Recorded> = {};
    for (const [name, { run, ...flags }] of Object.entries(questions(chainKey))) {
      byQuestion[name] = await ask(flags, run);
    }
    trace[chainKey] = byQuestion;
  }
  return trace;
}

describe('features ask a chain about approval', () => {
  it('asks the same chain the same thing and returns the same result as recorded', async () => {
    const trace = await record();
    if (process.env.RECORD_QUESTIONS_FIXTURE) writeFileSync(FIXTURE_PATH, `${JSON.stringify(trace, null, 2)}\n`);
    else expect(trace).toEqual(recorded);
  });

  it('covers a hub, an EVM spoke, a Stellar and one other source', () => {
    expect(Object.keys(recorded)).toEqual([...SOURCES]);
  });
});
