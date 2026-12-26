// What `new Sodax(...)` refuses, each with the line to write instead, and what an instance says it acts on.
import { CHAIN_KEYS, ChainKeys, HUB_CHAIN_KEY, getChainType } from '@sodax/types';
import { describe, expect, it } from 'vitest';
import { Sodax, isListedChainKey } from './Sodax.js';
import { chains, features } from './all.js';
import { untyped } from './test-utils/recordChainQuestions.js';

/** A v2 or untyped caller: the compiler refuses these options, so the constructor has to. */
const create = (options?: unknown) => () => new Sodax(untyped(options));
const EVERYTHING =
  "new Sodax() takes `chains` and `features`. To list everything: import { chains, features } from '@sodax/sdk/all' and write new Sodax({ chains, features }).";

describe('new Sodax() without what the instance is made of', () => {
  it.each([
    ['no options', undefined],
    ['options without the two lists', { fee: undefined }],
    ['chains alone', { chains }],
    ['features alone', { features }],
  ])('refuses %s and says how to list everything', (_name, options) => {
    expect(create(options)).toThrow(EVERYTHING);
  });
});

describe('new Sodax() with a v2 option that moved', () => {
  it.each(['swaps', 'moneyMarket', 'bridge', 'leverageYield', 'dex'])(
    'refuses the option %s and names its entry',
    key => {
      expect(create({ chains, features, [key]: {} })).toThrow(
        `The option \`${key}\` moved onto its entry. Write features: { ${key}: ${key}.with({ ... }) } with the same value.`,
      );
    },
  );

  it.each([
    ['swapsOptions', 'swaps'],
    ['bridgeOptions', 'bridge'],
  ])('refuses the removed option %s and names the setting that replaces it', (key, feature) => {
    expect(create({ chains, features, [key]: { useBackendSubmitTx: false } })).toThrow(
      `The option \`${key}\` was removed. Write features: { ${feature}: ${feature}.with({ useBackendSubmitTx }) }.`,
    );
  });

  it('refuses the settings of a chain under `chains` and names the entry they sit on now', () => {
    expect(create({ chains: { [ChainKeys.BASE_MAINNET]: { rpcUrl: 'https://base.example' } }, features })).toThrow(
      'chains["0x2105.base"] holds the settings of a chain, as in v2. Settings now sit on the entry of the chain type: chains: { evm: evm.with({ "0x2105.base": { ... } }) }.',
    );
    expect(create({ chains: { [ChainKeys.SOLANA_MAINNET]: {} }, features })).toThrow(
      'chains: { solana: solana.with({ "solana": { ... } }) }',
    );
  });

  it("refuses Sonic's settings under `chains` and names the `hub` option", () => {
    expect(create({ chains: { [HUB_CHAIN_KEY]: { rpcUrl: 'https://sonic.example' } }, features })).toThrow(
      'chains["sonic"] holds the settings of a chain, as in v2. The settings of the hub are the `hub` option: hub: { ... }.',
    );
  });
});

describe('new Sodax() with a value that is not the entry of its key', () => {
  it.each([
    ['an entry under the key of another chain type', { chains: { evm: chains.solana }, features: {} }, 'chains', 'evm'],
    ['a key that is no chain type', { chains: { everything: chains.evm }, features: {} }, 'chains', 'everything'],
    ['a feature under `chains`', { chains: { swaps: features.swaps }, features: {} }, 'chains', 'swaps'],
    ['a chain type under `features`', { chains: {}, features: { evm: chains.evm } }, 'features', 'evm'],
    ['a value that is no entry', { chains: {}, features: { swaps: true } }, 'features', 'swaps'],
  ])('refuses %s', (_name, options, kind, key) => {
    expect(create(options)).toThrow(
      `${kind}.${key} is not the entry \`${key}\`. If "${key}" is right, import { ${key} } from '@sodax/sdk/${kind}/${key}' and pass it in \`${kind}\` of new Sodax({ chains, features }).`,
    );
  });

  it('takes a key set to `undefined` as not listed, as its type says', () => {
    const sodax = new Sodax({
      chains: { evm: chains.evm, solana: undefined, stellar: undefined },
      features: { swaps: features.swaps, moneyMarket: undefined },
    });

    expect(isListedChainKey(sodax, ChainKeys.ARBITRUM_MAINNET)).toBe(true);
    expect(isListedChainKey(sodax, ChainKeys.SOLANA_MAINNET)).toBe(false);
    expect(sodax.swaps).toBeDefined();
    expect(() => Reflect.get(sodax, 'moneyMarket')).toThrow('"moneyMarket" is not in `features`');
    expect(create({ chains: { stellar: undefined }, features: { sponsoring: features.sponsoring } })).toThrow(
      'features.sponsoring needs chains.stellar',
    );
  });

  it('accepts an entry that was given settings', () => {
    const evm = chains.evm.with({ [ChainKeys.BASE_MAINNET]: { rpcUrl: 'https://base.example' } });
    expect(new Sodax({ chains: { evm }, features: {} }).spoke.evm).toBeDefined();
  });
});

describe('what the compiler refuses', () => {
  it('is a missing list, a v2 option, and a feature without the chain type it needs', () => {
    const refused = [
      // @ts-expect-error `chains` and `features` are required
      () => new Sodax(),
      // @ts-expect-error `features` is required
      () => new Sodax({ chains }),
      // @ts-expect-error the option moved onto the swaps entry
      () => new Sodax({ chains, features, swaps: { useBackendSubmitTx: false } }),
      // @ts-expect-error sponsoring needs the chain type stellar
      () => new Sodax({ chains: { evm: chains.evm }, features: { sponsoring: features.sponsoring } }),
    ];
    for (const createRefused of refused) expect(createRefused).toThrow();

    const accepted = new Sodax({ chains: { stellar: chains.stellar }, features: { sponsoring: features.sponsoring } });
    expect(accepted.sponsoring).toBeDefined();
    // @ts-expect-error swaps is not listed, so it is not on the instance
    expect(() => accepted.swaps).toThrow();
    // @ts-expect-error evm is not listed, so its service is not on `spoke`
    expect(() => accepted.spoke.evm).toThrow();
  });
});

describe('isListedChainKey', () => {
  const evmAlone = new Sodax({ chains: { evm: chains.evm }, features: { swaps: features.swaps } });

  it.each(CHAIN_KEYS)('says for %s whether an instance that lists EVM acts on it', chainKey => {
    expect(isListedChainKey(evmAlone, chainKey)).toBe(chainKey === HUB_CHAIN_KEY || getChainType(chainKey) === 'EVM');
  });

  it('is true for the hub alone on an instance that lists nothing, and for every chain on one that lists everything', () => {
    const nothing = new Sodax({ chains: {}, features: {} });
    const everything = new Sodax({ chains, features });

    expect(CHAIN_KEYS.filter(chainKey => isListedChainKey(nothing, chainKey))).toEqual([HUB_CHAIN_KEY]);
    expect(CHAIN_KEYS.filter(chainKey => isListedChainKey(everything, chainKey))).toEqual(CHAIN_KEYS);
  });
});
