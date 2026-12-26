// The chain keys an instance acts on, as the compiler sees them on `sodax.spoke` and through `isListedChainKey`.
import { ChainKeys, type SpokeChainKey } from '@sodax/types';
import { describe, expect, it } from 'vitest';
import { Sodax, isListedChainKey, type ListedChainKey } from './Sodax.js';
import { chains, features } from './all.js';
import { untypedInstance } from './test-utils/instance.js';

const { evm, solana } = chains;
const { swaps } = features;
const evmAlone = new Sodax({ chains: { evm }, features: { swaps } });
const evmAndSolana = new Sodax({ chains: { evm, solana }, features: { swaps } });
const everything = new Sodax({ chains, features });

const TOKEN = '0x0000000000000000000000000000000000000000';
const NOT_LISTED = 'is not in `chains`';

describe('a chain the call acts on, on an instance that lists one chain type', () => {
  it('is refused by the compiler and at run time when its chain type is not listed', async () => {
    // @ts-expect-error solana is not listed
    const limit = await evmAlone.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET);
    expect(limit).toMatchObject({ ok: false, error: { message: expect.stringContaining(NOT_LISTED) } });

    // @ts-expect-error solana is not listed
    const receipt = await evmAlone.spoke.verifyTxHash({ txHash: '0x', chainKey: ChainKeys.SOLANA_MAINNET });
    expect(receipt).toMatchObject({ ok: false, error: { message: expect.stringContaining(NOT_LISTED) } });

    // @ts-expect-error solana is not listed
    expect(() => evmAlone.spoke.getSpokeService(ChainKeys.SOLANA_MAINNET)).toThrow(NOT_LISTED);
  });

  it('compiles for a listed chain, for the hub and for any chain where everything is listed', () => {
    const accepted = (anyKey: SpokeChainKey, v2: Sodax) => [
      evmAlone.spoke.getLimit(TOKEN, ChainKeys.BASE_MAINNET),
      evmAlone.spoke.getLimit(TOKEN, ChainKeys.SONIC_MAINNET),
      evmAndSolana.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET),
      everything.spoke.getLimit(TOKEN, anyKey),
      v2.spoke.getLimit(TOKEN, anyKey),
      // @ts-expect-error a value typed as any chain key is not known to be listed
      evmAlone.spoke.getLimit(TOKEN, anyKey),
    ];
    expect(accepted).toBeTypeOf('function');
  });
});

describe('ListedChainKey', () => {
  it('is the hub and the chains of the listed chain types', () => {
    const base: ListedChainKey<typeof evmAlone> = ChainKeys.BASE_MAINNET;
    const hub: ListedChainKey<typeof evmAlone> = ChainKeys.SONIC_MAINNET;
    // @ts-expect-error solana is not listed
    const unlisted: ListedChainKey<typeof evmAlone> = ChainKeys.SOLANA_MAINNET;
    const everyKey = (key: SpokeChainKey): [ListedChainKey<typeof everything>, ListedChainKey<Sodax>] => [key, key];
    expect([base, hub, unlisted, everyKey(base)]).toHaveLength(4);
  });
});

describe('isListedChainKey as a type guard', () => {
  const fromRoute = (key: string): SpokeChainKey => {
    const found = Object.values(ChainKeys).find(chainKey => chainKey === key);
    if (!found) throw new Error(`no chain ${key}`);
    return found;
  };

  it('narrows a chain key that arrives at run time to the keys of that instance', () => {
    const limits = (key: SpokeChainKey) => {
      if (isListedChainKey(evmAlone, key)) return evmAlone.spoke.getLimit(TOKEN, key);
      if (isListedChainKey(evmAndSolana, key)) {
        // @ts-expect-error the key was narrowed by another instance
        return evmAlone.spoke.getLimit(TOKEN, key);
      }
      // Not listed: the key is still a chain key, for a destination.
      const destination: SpokeChainKey = key;
      return destination;
    };
    expect(limits).toBeTypeOf('function');
    expect(isListedChainKey(evmAlone, fromRoute(ChainKeys.BASE_MAINNET))).toBe(true);
    expect(isListedChainKey(evmAlone, fromRoute(ChainKeys.SOLANA_MAINNET))).toBe(false);
    expect(isListedChainKey(everything, fromRoute(ChainKeys.SOLANA_MAINNET))).toBe(true);
  });
});

describe('an instance that lists more', () => {
  it('is accepted where an instance type that lists less is required', () => {
    const takesApp = (sodax: typeof evmAlone) => sodax;
    const v2 = (sodax: Sodax) => takesApp(sodax);
    expect(takesApp(everything)).toBe(everything);
    expect(takesApp(evmAndSolana)).toBe(evmAndSolana);
    expect(v2).toBeTypeOf('function');
    // @ts-expect-error an instance that lists less has no solana
    const needsSolana: typeof evmAndSolana = evmAlone;
    expect(needsSolana).toBe(evmAlone);
  });
});

describe('isListedChainKey where the type cannot tell what is listed', () => {
  it('narrows nothing on a type that lists every chain type, which may hold an instance that lists less', () => {
    const keyLength = (sodax: Sodax, key: SpokeChainKey) => (isListedChainKey(sodax, key) ? 0 : key.length);
    const evmAloneAsV2: Sodax = untypedInstance({ chains: { evm }, features: { swaps } });
    expect(keyLength(evmAloneAsV2, ChainKeys.SOLANA_MAINNET)).toBe(ChainKeys.SOLANA_MAINNET.length);
  });

  it('does not count a chain type under an optional key, like its service', async () => {
    const mayListSolana = (chains: { evm: typeof evm; solana?: typeof solana }) =>
      new Sodax({ chains, features: { swaps } });
    const without = mayListSolana({ evm });

    // @ts-expect-error a chain type that may be missing is not typed as listed
    const limit = await without.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET);
    expect(limit).toMatchObject({ ok: false, error: { message: expect.stringContaining(NOT_LISTED) } });
    // @ts-expect-error a service that may be missing is not typed as present
    expect(() => without.spoke.solana).toThrow('solana');
  });

  it('takes the chain keys every member of a union of instance types has', () => {
    const either = (sodax: typeof evmAlone | typeof evmAndSolana, key: SpokeChainKey) => {
      if (!isListedChainKey(sodax, key)) return key.length;
      // @ts-expect-error solana is not listed by every member
      const solanaKey: typeof ChainKeys.SOLANA_MAINNET = key;
      return solanaKey;
    };
    expect(either(evmAlone, ChainKeys.SOLANA_MAINNET)).toBe(ChainKeys.SOLANA_MAINNET.length);
  });

  it('says yes for a chain the type does not name when the value holds an instance that lists more', () => {
    const asTheApp: typeof evmAlone = everything;
    expect(isListedChainKey(asTheApp, ChainKeys.SOLANA_MAINNET)).toBe(true);
  });

  it('needs an instance whose type carries its chain keys', () => {
    const answerAlone = { spoke: { isListed: (key: SpokeChainKey) => evmAlone.spoke.isListed(key) } };
    // @ts-expect-error the answer alone says nothing about the chain keys to narrow to
    expect(isListedChainKey(answerAlone, ChainKeys.BASE_MAINNET)).toBe(true);
  });
});
