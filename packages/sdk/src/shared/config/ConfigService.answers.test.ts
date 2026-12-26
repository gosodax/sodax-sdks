// Pins every answer of `sodax.config` and the content of `sodax.instanceConfig`: they describe what SODAX supports
// and how the instance is configured, whatever the instance was built from. Each answer is recorded as a digest.
// Re-record with RECORD_QUESTIONS_FIXTURE=1 only when a change of the packaged configuration is intended.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CHAIN_KEYS, type SodaxOptions, type SpokeChainKey, sodaxConfig } from '@sodax/types';
import { describe, expect, it } from 'vitest';
import { UNKNOWN_CHAIN_KEY, untyped } from '../../test-utils/recordChainQuestions.js';
import { chains, features } from '../../all.js';
import { type Entries, assemble } from '../entities/assemble.js';
import { Sodax } from '../../Sodax.js';
import { ConfigService } from './ConfigService.js';
import recorded from './ConfigService.answers.fixture.json' with { type: 'json' };

const FIXTURE_PATH = fileURLToPath(new URL('./ConfigService.answers.fixture.json', import.meta.url));
const UNKNOWN_ADDRESS = '0x00000000000000000000000000000000000000Ff';

const chainKeys: SpokeChainKey[] = [...CHAIN_KEYS, untyped(UNKNOWN_CHAIN_KEY)];
const tokensOf = (chainKey: SpokeChainKey) => Object.values(sodaxConfig.chains[chainKey]?.supportedTokens ?? {});
const everyToken = CHAIN_KEYS.flatMap(tokensOf);
/** Every hub-side address the packaged configuration names, and one it does not. */
const hubAddresses = [
  ...new Set([
    ...everyToken.flatMap(token => [token.hubAsset, token.vault]),
    ...sodaxConfig.moneyMarket.supportedReserveAssets,
    ...Object.entries(sodaxConfig.dex.statATokenAddresses).flat(),
    sodaxConfig.hub.addresses.xSoda,
    UNKNOWN_ADDRESS,
  ]),
].map(address => untyped(address));
const relayChainIds = [...Object.values(sodaxConfig.relay.relayChainIdMap), 0n];

/** One answer, or the error a call throws, so a refusal is recorded like any other answer. */
function answer(call: () => unknown): unknown {
  try {
    return call();
  } catch (error) {
    return `throws ${error instanceof Error ? error.message : String(error)}`;
  }
}
const perChain = (call: (chainKey: SpokeChainKey) => unknown) =>
  chainKeys.map(chainKey => answer(() => call(chainKey)));
const perToken = (call: (chainKey: SpokeChainKey, address: string, symbol: string) => unknown) =>
  chainKeys.flatMap(chainKey =>
    [...tokensOf(chainKey), { address: UNKNOWN_ADDRESS, symbol: 'NOT-A-TOKEN' }].map(token =>
      answer(() => call(chainKey, token.address, token.symbol)),
    ),
  );
const perHubAddress = <A>(addresses: A[], call: (address: A) => unknown) =>
  addresses.map(address => answer(() => call(address)));

/** Every public method of `ConfigService`, called with every input the packaged configuration gives it. */
const METHODS: Record<string, (config: ConfigService) => unknown> = {
  getChains: config => config.getChains(),
  getSwapTokens: config => config.getSwapTokens(),
  getSwapTokensByChainId: config => perChain(chainKey => config.getSwapTokensByChainId(chainKey)),
  getRelayChainIdMap: config => config.getRelayChainIdMap(),
  getMoneyMarketTokens: config => config.getMoneyMarketTokens(),
  getMoneyMarketToken: config => perToken((chainKey, address) => config.getMoneyMarketToken(chainKey, address)),
  getMoneyMarketReserveAssets: config => config.getMoneyMarketReserveAssets(),
  isValidOriginalAssetAddress: config =>
    perToken((chainKey, address) => config.isValidOriginalAssetAddress(chainKey, address)),
  getOriginalAssetAddress: config =>
    perChain(chainKey => perHubAddress(hubAddresses, address => config.getOriginalAssetAddress(chainKey, address))),
  getXTokenFromHubAsset: config => perHubAddress(hubAddresses, address => config.getXTokenFromHubAsset(address)),
  getSpokeTokenFromOriginalAssetAddress: config =>
    perToken((chainKey, address) => config.getSpokeTokenFromOriginalAssetAddress(chainKey, address)),
  isValidHubAsset: config => perHubAddress(hubAddresses, address => config.isValidHubAsset(address)),
  isSodaVaultHubAsset: config => perHubAddress(hubAddresses, address => config.isSodaVaultHubAsset(address)),
  isValidChainHubAsset: config =>
    perChain(chainKey => perHubAddress(hubAddresses, address => config.isValidChainHubAsset(chainKey, address))),
  isValidSpokeChainKey: config => perChain(chainKey => config.isValidSpokeChainKey(chainKey)),
  isValidIntentRelayChainId: config => perHubAddress(relayChainIds, id => config.isValidIntentRelayChainId(id)),
  getSupportedHubChains: config => config.getSupportedHubChains(),
  getHubChainConfig: config => config.getHubChainConfig(),
  getSupportedSpokeChains: config => config.getSupportedSpokeChains(),
  getSpokeChainKeyFromIntentRelayChainId: config =>
    perHubAddress(relayChainIds, id => config.getSpokeChainKeyFromIntentRelayChainId(untyped(id))),
  getSupportedTokensPerChain: config => config.getSupportedTokensPerChain(),
  getSupportedMoneyMarketTokensByChainId: config =>
    perChain(chainKey => config.getSupportedMoneyMarketTokensByChainId(chainKey)),
  getSupportedMoneyMarketTokens: config => config.getSupportedMoneyMarketTokens(),
  getSupportedSwapTokensByChainId: config => perChain(chainKey => config.getSupportedSwapTokensByChainId(chainKey)),
  getSupportedSwapTokens: config => config.getSupportedSwapTokens(),
  findSupportedTokenBySymbol: config =>
    perToken((chainKey, _address, symbol) => config.findSupportedTokenBySymbol(chainKey, symbol)),
  isValidStakedATokenAddress: config =>
    perHubAddress(hubAddresses, address => config.isValidStakedATokenAddress(address)),
  getOriginalAssetsFromVault: config =>
    perChain(chainKey => perHubAddress(hubAddresses, address => config.getOriginalAssetsFromVault(chainKey, address))),
  getSodaTokenAddress: config => perChain(chainKey => config.getSodaTokenAddress(chainKey)),
  getOriginalAssetAddressFromStakedATokenAddress: config =>
    perChain(chainKey =>
      perHubAddress(hubAddresses, address => config.getOriginalAssetAddressFromStakedATokenAddress(chainKey, address)),
    ),
  findTokenByOriginalAddress: config =>
    perToken((chainKey, address) => config.findTokenByOriginalAddress(address, chainKey)),
  getDexPools: config => config.getDexPools(),
  getSodaToken: config => perChain(chainKey => config.getSodaToken(chainKey)),
  isMoneyMarketSupportedToken: config =>
    perToken((chainKey, address) => config.isMoneyMarketSupportedToken(chainKey, address)),
  isMoneyMarketReserveAsset: config =>
    perHubAddress(hubAddresses, address => config.isMoneyMarketReserveAsset(address)),
  isInitialized: config => config.isInitialized(),
  getChainConfig: config => perChain(chainKey => config.getChainConfig(chainKey)),
};
/** Members of the class that answer nothing: what builds its lookups, and `initialize`, which is recorded last. */
const NOT_ANSWERS = [
  'constructor',
  'initialize',
  'loadSodaxConfigDataStructures',
  'loadSpokeChainDataStructures',
  'loadSpokeChainConfigDataStructures',
];
const descriptors = Object.entries(Object.getOwnPropertyDescriptors(ConfigService.prototype));
const GETTERS = descriptors.filter(([, descriptor]) => descriptor.get).map(([name]) => name);
const DECLARED_METHODS = descriptors.filter(([, descriptor]) => !descriptor.get).map(([name]) => name);

function printable(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') return `${value}n`;
  if (value instanceof Map) return { map: [...value] };
  if (value instanceof Set) return { set: [...value] };
  if (value === undefined) return '<undefined>';
  if (typeof value === 'function') return '<function>';
  return value;
}
const digest = (value: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(value, printable) ?? '<undefined>')
    .digest('hex');

/** The digest of every answer of one instance. Key order and array order count: a caller can see both. */
async function answersOf(
  { config, instanceConfig }: Pick<Sodax, 'config' | 'instanceConfig'>,
  initialize: () => Promise<unknown>,
): Promise<Record<string, string>> {
  const answers: Record<string, string> = { instanceConfig: digest(instanceConfig) };
  for (const name of GETTERS) answers[`config.${name}`] = digest(answer(() => Reflect.get(config, name)));
  for (const [name, call] of Object.entries(METHODS)) answers[`config.${name}()`] = digest(call(config));
  for (const field of ['fee', 'apiKey'] as const) answers[`config.${field}`] = digest(config[field]);
  answers['config.initialize()'] = digest(await initialize());
  answers['config.isInitialized(), afterwards'] = digest(config.isInitialized());
  return answers;
}

const OPTIONS: SodaxOptions = {
  fee: { address: '0x1111111111111111111111111111111111111111', percentage: 25 },
  swaps: { partnerFee: { address: '0x2222222222222222222222222222222222222222', percentage: 10 } },
};
const INSTANCES: Record<string, () => Sodax> = {
  'new Sodax()': () => new Sodax(),
  'new Sodax(options)': () => new Sodax(OPTIONS),
};

const ENTRY_SETS: Record<string, Entries> = {
  'every entry': { chains, features },
  'the EVM entry alone': { chains: { evm: chains.evm }, features: {} },
  'no entry': { chains: {}, features: {} },
};

describe('the answers of sodax.config and the content of sodax.instanceConfig', () => {
  it('records every public method of ConfigService', () => {
    const own = Object.getOwnPropertyNames(new Sodax().config).filter(
      name => typeof Reflect.get(new Sodax().config, name) === 'function',
    );
    const expected = [...DECLARED_METHODS, ...own].filter(name => !NOT_ANSWERS.includes(name)).sort();
    expect(Object.keys(METHODS).sort()).toEqual(expected);
  });

  it('equal the recorded ones', async () => {
    const trace: Record<string, Record<string, string>> = {};
    for (const [name, build] of Object.entries(INSTANCES)) {
      const sodax = build();
      trace[name] = await answersOf(sodax, () => sodax.initialize());
    }

    if (process.env.RECORD_QUESTIONS_FIXTURE) writeFileSync(FIXTURE_PATH, `${JSON.stringify(trace, null, 2)}\n`);
    expect(trace).toEqual(recorded);
  });

  it.each(Object.entries(ENTRY_SETS))('are the same for an instance built from %s', async (_name, entries) => {
    const plain = assemble(undefined, entries);
    expect(await answersOf(plain, () => plain.config.initialize())).toEqual(recorded['new Sodax()']);
    const configured = assemble(OPTIONS, entries);
    expect(await answersOf(configured, () => configured.config.initialize())).toEqual(recorded['new Sodax(options)']);
  });
});
