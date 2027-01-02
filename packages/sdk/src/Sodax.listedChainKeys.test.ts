// The chain keys an instance acts on, as the compiler sees them on `sodax.spoke` and through `isListedChainKey`.
import { ChainKeys, type SpokeChainKey } from '@sodax/types';
import { describe, expect, it } from 'vitest';
import { Sodax, isListedChainKey, type ListedChainKey } from './Sodax.js';
import { chains, features } from './all.js';
import {
  LeverageYieldService,
  type LeverageYieldServiceConstructorParams,
} from './features/leverageYield/LeverageYieldService.js';
import { PartnerFeeClaimService } from './features/partners/PartnerFeeClaimService.js';
import { PartnerService } from './features/partners/PartnerService.js';
import { SponsoringService } from './features/sponsoring/SponsoringService.js';
import { SwapService, type SwapServiceConstructorParams } from './features/swaps/SwapService.js';
import type { ChainEntries } from './shared/chain/ChainEntry.js';
import type { FeatureEntries } from './shared/entities/FeatureEntry.js';
import { SpokeService } from './shared/services/spoke/SpokeService.js';
import { untypedInstance } from './test-utils/instance.js';
import type { Same } from './test-utils/typeTests.js';

const { evm, solana } = chains;
const { swaps } = features;
const evmAlone = new Sodax({ chains: { evm }, features: { swaps } });
const evmAndSolana = new Sodax({ chains: { evm, solana }, features: { swaps } });
const everything = new Sodax({ chains, features });
// What an app that types its instance `any` holds.
type Untyped = any;
const solanaAlone = new Sodax({ chains: { solana }, features: { swaps } });
const mayListSolana = (chains: { evm: typeof evm; solana?: typeof solana }) =>
  new Sodax({ chains, features: { swaps } });
/** Every feature whose service takes the chain a call acts on. `sponsoring` needs stellar, and `partners` acts on the hub. */
const actingFeatures = {
  swaps,
  moneyMarket: features.moneyMarket,
  dex: features.dex,
  migration: features.migration,
  bridge: features.bridge,
  staking: features.staking,
  recovery: features.recovery,
  leverageYield: features.leverageYield,
};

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

  it("is refused on a feature's own `spoke` as on the instance's, which it is", async () => {
    const { moneyMarket: lending, migration: migrating, bridge: bridging, dex: trading } = features;
    const sodax = new Sodax({
      chains: { evm },
      features: { swaps, moneyMarket: lending, migration: migrating, bridge: bridging, dex: trading },
    });
    for (const feature of [sodax.swaps, sodax.moneyMarket, sodax.migration, sodax.bridge, sodax.dex.assetService]) {
      expect(feature.spoke).toBe(sodax.spoke);
    }

    // @ts-expect-error solana is not listed
    const limit = await sodax.swaps.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET);
    expect(limit).toMatchObject({ ok: false, error: { message: expect.stringContaining(NOT_LISTED) } });
    const refused = () => [
      // @ts-expect-error solana is not listed
      sodax.moneyMarket.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET),
      // @ts-expect-error solana is not listed
      sodax.migration.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET),
      // @ts-expect-error solana is not listed
      sodax.bridge.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET),
      // @ts-expect-error solana is not listed
      sodax.dex.assetService.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET),
    ];
    const accepted = (anyKey: SpokeChainKey) => [
      sodax.swaps.spoke.getLimit(TOKEN, ChainKeys.BASE_MAINNET),
      sodax.swaps.spoke.getLimit(TOKEN, ChainKeys.SONIC_MAINNET),
      everything.swaps.spoke.getLimit(TOKEN, anyKey),
    ];
    expect([refused, accepted]).toHaveLength(2);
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

describe('an instance type is exact', () => {
  const takesApp = (sodax: typeof evmAlone) => sodax;

  it('refuses an instance that may act on more chains, and one that acts on fewer', () => {
    expect(takesApp(evmAlone)).toBe(evmAlone);
    // @ts-expect-error an instance that lists everything acts on more chains
    expect(takesApp(everything)).toBe(everything);
    // @ts-expect-error an instance that lists solana too acts on more chains
    expect(takesApp(evmAndSolana)).toBe(evmAndSolana);
    // @ts-expect-error the v2 type lists everything
    const v2 = (sodax: Sodax) => takesApp(sodax);
    expect(v2).toBeTypeOf('function');
    // @ts-expect-error an instance that lists less has no solana
    const needsSolana: typeof evmAndSolana = evmAlone;
    expect(needsSolana).toBe(evmAlone);
  });

  it('refuses an instance built from an optional chain entry, which may act on more', () => {
    const without = mayListSolana({ evm });
    // @ts-expect-error the instance may list solana
    expect(takesApp(without)).toBe(without);
    const takesEither = (sodax: typeof without) => sodax;
    expect(takesEither(evmAlone)).toBe(evmAlone);
  });

  it('takes a feature of an instance that lists more where one typed for fewer chains is required', () => {
    const takesSwaps = (swapService: typeof evmAlone.swaps) => swapService;
    expect(takesSwaps(evmAndSolana.swaps)).toBe(evmAndSolana.swaps);
    expect(takesSwaps(everything.swaps)).toBe(everything.swaps);
  });

  it('refuses a service typed for fewer chains where one typed for more is required', () => {
    // @ts-expect-error the service acts on fewer chains than every chain
    const wide: SwapService = evmAlone.swaps;
    // @ts-expect-error the service has no solana
    const more: typeof evmAndSolana.swaps = evmAlone.swaps;
    // @ts-expect-error the spoke acts on fewer chains than every chain
    const wideSpoke: SpokeService = evmAlone.swaps.spoke;
    expect([wide, more, wideSpoke]).toEqual([evmAlone.swaps, evmAlone.swaps, evmAlone.spoke]);
  });

  it('types every service that acts on a chain by the chains of its instance, in one direction', () => {
    const fewer = new Sodax({ chains: { evm }, features: actingFeatures });
    const more = new Sodax({ chains: { evm, solana }, features: actingFeatures });
    type ServicesOf<S extends typeof fewer | typeof more> = Pick<S, keyof typeof actingFeatures> &
      Pick<S['dex'], 'assetService' | 'clService'>;
    type Fewer = ServicesOf<typeof fewer>;
    type More = ServicesOf<typeof more>;
    type TakenForMore = { [N in keyof Fewer]: Fewer[N] extends More[N] ? N : never }[keyof Fewer];
    const noneIsTakenForMore: Same<TakenForMore, never> = true;
    const eachIsTakenForFewer: More extends Fewer ? true : false = true;
    expect([noneIsTakenForMore, eachIsTakenForFewer, more.spoke.isListed(ChainKeys.SOLANA_MAINNET)]).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('builds a service from the parts of an instance, typed for the chains of that instance', () => {
    const rebuilt = new SwapService<ListedChainKey<typeof evmAlone>>(evmAlone.swaps);
    const asListed: typeof evmAlone.swaps = rebuilt;
    const v2: SwapService = new SwapService(everything.swaps);
    // @ts-expect-error a spoke that acts on fewer chains cannot serve every chain
    const tooWide: SwapService = new SwapService<SpokeChainKey>(evmAlone.swaps);
    expect([asListed.spoke, v2.spoke, tooWide.spoke]).toEqual([evmAlone.spoke, everything.spoke, evmAlone.spoke]);
  });

  it('refuses the constructor params of a service typed for fewer chains where more are required', () => {
    const fewer = new Sodax({ chains: { evm }, features: actingFeatures });
    const swapParams: SwapServiceConstructorParams<ListedChainKey<typeof fewer>> = fewer.swaps;
    const yieldParams: LeverageYieldServiceConstructorParams<ListedChainKey<typeof fewer>> = {
      hubProvider: fewer.hubProvider,
      config: fewer.config,
      spoke: fewer.swaps.spoke,
      backendApi: fewer.backendApi,
    };
    // @ts-expect-error params that hold a spoke for fewer chains are not the params of a service for every chain
    const wideSwapParams: SwapServiceConstructorParams = swapParams;
    // @ts-expect-error
    const wideYieldParams: LeverageYieldServiceConstructorParams = yieldParams;
    // @ts-expect-error the spoke they hold acts on fewer chains
    const wideSpoke: SpokeService = swapParams.spoke;
    // @ts-expect-error so they build no service for every chain
    const wideSwaps = new SwapService<SpokeChainKey>(swapParams);
    // @ts-expect-error
    const wideYield = new LeverageYieldService<SpokeChainKey>(yieldParams);
    const rebuilt: typeof fewer.leverageYield = new LeverageYieldService(yieldParams);
    expect([wideSwapParams.spoke, wideYieldParams.spoke, wideSpoke, wideSwaps.spoke]).toEqual(
      Array.from({ length: 4 }, () => fewer.spoke),
    );
    expect([wideYield, rebuilt].every(service => service instanceof LeverageYieldService)).toBe(true);
  });

  it('takes the spoke of an instance as the type of that spoke', () => {
    const listsBase = (spoke: typeof evmAlone.spoke) => spoke.isListed(ChainKeys.BASE_MAINNET);
    const listsSolana = (spoke: typeof evmAndSolana.spoke) => spoke.isListed(ChainKeys.SOLANA_MAINNET);
    expect([listsBase(evmAlone.spoke), listsBase(evmAlone.swaps.spoke), listsBase(evmAndSolana.spoke)]).toEqual([
      true,
      true,
      true,
    ]);
    // @ts-expect-error a spoke that lists fewer chain types is refused
    expect(listsSolana(evmAlone.spoke)).toBe(false);
    // @ts-expect-error and so is the same spoke read from a feature, whose type keeps every chain service
    expect(listsSolana(evmAlone.swaps.spoke)).toBe(false);
  });

  it('types a spoke built by hand for every chain, as v2 did, though it serves the hub alone', () => {
    const byHand: SpokeService = new SpokeService(evmAlone);
    expect([ChainKeys.SONIC_MAINNET, ChainKeys.BASE_MAINNET].map(chainKey => byHand.isListed(chainKey))).toEqual([
      true,
      false,
    ]);
  });

  it('loses the chains of sodax.spoke once instanceof has checked it, and keeps those of the spoke of a feature', () => {
    const checked = (spoke: typeof evmAlone.spoke): SpokeService | undefined =>
      spoke instanceof SpokeService ? spoke : undefined;
    const ofFeature = (spoke: typeof evmAlone.swaps.spoke) =>
      // @ts-expect-error the spoke of a feature is the class already, so the check changes nothing
      spoke instanceof SpokeService && spoke.getSpokeService(ChainKeys.SOLANA_MAINNET);
    expect(checked(evmAlone.spoke)?.isListed(ChainKeys.SOLANA_MAINNET)).toBe(false);
    expect(ofFeature).toBeTypeOf('function');
  });

  it('builds the partner services, which act on the hub alone, on a spoke typed for fewer chains', () => {
    const { config, hubProvider } = evmAlone;
    const onFeatureSpoke = new PartnerService({ config, hubProvider, spoke: evmAlone.swaps.spoke });
    const feeClaim = new PartnerFeeClaimService({ config, hubProvider, spoke: evmAlone.swaps.spoke });
    expect([onFeatureSpoke.feeClaim, feeClaim].every(service => service instanceof PartnerFeeClaimService)).toBe(true);
  });

  it('builds the sponsoring service, which reads the Stellar service alone, on every spoke that acts on Stellar', () => {
    const listsStellar = new Sodax({ chains: { evm, stellar: chains.stellar }, features: { swaps } });
    const { config, backendApi: api } = listsStellar;
    const services = [
      new SponsoringService({ config, api, spoke: listsStellar.spoke }),
      new SponsoringService({ config, api, spoke: listsStellar.swaps.spoke }),
      new SponsoringService({ config, api, spoke: everything.spoke }),
    ];
    const unlisted = [
      // @ts-expect-error `sodax.spoke` of an instance that leaves `stellar` out has no Stellar service
      () => new SponsoringService({ config, api, spoke: evmAlone.spoke }),
      // @ts-expect-error the spoke of a feature has the Stellar service in its type, and does not act on Stellar
      () => new SponsoringService({ config, api, spoke: evmAlone.swaps.spoke }),
    ];
    const built = [...services, ...unlisted.map(build => build())];
    expect(built.every(service => service instanceof SponsoringService)).toBe(true);
  });

  it('keeps one chain key in an allowance check of a service typed for one chain', () => {
    const onBase = (service: SwapService<typeof ChainKeys.BASE_MAINNET>, token: `0x${string}`) => [
      service.spoke.isAllowanceValid({
        srcChainKey: ChainKeys.BASE_MAINNET,
        token,
        amount: 1n,
        owner: token,
        spender: token,
      }),
      service.spoke.isAllowanceValid({
        // @ts-expect-error the service is typed for Base alone
        srcChainKey: ChainKeys.ARBITRUM_MAINNET,
        token,
        amount: 1n,
        owner: token,
        spender: token,
      }),
    ];
    expect(onBase).toBeTypeOf('function');
  });

  it('refuses a type that dropped its statement of chain keys where an instance type is required', () => {
    type Stateless = Omit<typeof evmAndSolana, '~listedChainKeys'>;
    const stateless: Stateless = evmAndSolana;
    // @ts-expect-error a type that does not state its chain keys is not an instance type
    expect(takesApp(stateless)).toBe(evmAndSolana);
    const answer = (key: SpokeChainKey) => {
      if (!isListedChainKey(stateless, key)) return false;
      const afterYes: Same<typeof key, SpokeChainKey> = true;
      return afterYes;
    };
    expect(answer(ChainKeys.SOLANA_MAINNET)).toBe(true);
  });

  it('follows the spoke it is given: an object put together from an instance and the spoke of another lists what that spoke lists', () => {
    const assembled: typeof evmAlone = { ...evmAlone, spoke: evmAndSolana.spoke };
    expect(isListedChainKey(assembled, ChainKeys.SOLANA_MAINNET)).toBe(true);
  });

  it('leaves out a chain entry that is only ever unset, as the instance does', () => {
    const unset = new Sodax({ chains: { evm, solana: undefined }, features: { swaps } });
    expect(takesApp(unset)).toBe(unset);
    const sameKeys: Same<ListedChainKey<typeof unset>, ListedChainKey<typeof evmAlone>> = true;
    expect([sameKeys, unset.spoke.isListed(ChainKeys.SOLANA_MAINNET)]).toEqual([true, false]);
  });
});

describe('the source of a status read', () => {
  const { bridge } = features;
  const sodax = new Sodax({ chains: { evm }, features: { swaps, bridge } });
  const srcTxHash = '0x';

  it('is any chain on the intent relay, and an MPC-relay chain only where its chain type is listed', () => {
    const onSolana = () => sodax.bridge.getDetailedStatus({ srcChainKey: ChainKeys.SOLANA_MAINNET, srcTxHash });
    const onTron = () =>
      // @ts-expect-error the record of an MPC-relay source is read through its chain type, which is not listed
      sodax.bridge.getDetailedStatus({ srcChainKey: ChainKeys.TRON_MAINNET, srcTxHash });
    const swapOnTron = () =>
      // @ts-expect-error the record of an MPC-relay source is read through its chain type, which is not listed
      sodax.swaps.getDetailedStatus({ srcChainKey: ChainKeys.TRON_MAINNET, srcTxHash });
    const onEverything = () => everything.bridge.getDetailedStatus({ srcChainKey: ChainKeys.TRON_MAINNET, srcTxHash });
    expect([onSolana, onTron, swapOnTron, onEverything].every(read => typeof read === 'function')).toBe(true);
  });
});

describe('a record whose type is a union', () => {
  it('types the instance by the chain types every member lists, and narrows nothing', async () => {
    const either = (solanaAlone: boolean) =>
      new Sodax({ chains: solanaAlone ? { solana } : { evm }, features: { swaps } });
    const declared = (chains: { evm: typeof evm } | { solana: typeof solana }) =>
      new Sodax({ chains, features: { swaps } });
    const sodax = either(false);

    // @ts-expect-error solana is listed by one member only
    const limit = await sodax.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET);
    expect(limit).toMatchObject({ ok: false, error: { message: expect.stringContaining(NOT_LISTED) } });
    // @ts-expect-error evm is listed by one member only
    expect(() => declared({ solana }).spoke.evm).toThrow('evm');

    const hubAlone: Same<ListedChainKey<typeof sodax>, typeof ChainKeys.SONIC_MAINNET> = true;
    const sameDeclared: Same<ListedChainKey<ReturnType<typeof declared>>, typeof ChainKeys.SONIC_MAINNET> = true;
    const answer = (key: SpokeChainKey) => {
      if (isListedChainKey(sodax, key)) {
        const afterYes: Same<typeof key, SpokeChainKey> = true;
        return afterYes;
      }
      const afterNo: Same<typeof key, SpokeChainKey> = true;
      return !afterNo;
    };
    expect([hubAlone, sameDeclared, answer(ChainKeys.BASE_MAINNET), answer(ChainKeys.SOLANA_MAINNET)]).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('types a feature as listed only where every member lists it', () => {
    const mayHaveSwaps = (withSwaps: boolean) => new Sodax({ chains: { evm }, features: withSwaps ? { swaps } : {} });
    // @ts-expect-error swaps is listed by one member only
    expect(() => mayHaveSwaps(false).swaps).toThrow('swaps');
  });
});

describe('isListedChainKey where the type cannot tell what is listed', () => {
  it('narrows nothing on a type that lists every chain type, which may hold an instance that lists less', () => {
    const keyLength = (sodax: Sodax, key: SpokeChainKey) => (isListedChainKey(sodax, key) ? 0 : key.length);
    const evmAloneAsV2: Sodax = untypedInstance({ chains: { evm }, features: { swaps } });
    expect(keyLength(evmAloneAsV2, ChainKeys.SOLANA_MAINNET)).toBe(ChainKeys.SOLANA_MAINNET.length);
  });

  it('does not count a chain type under an optional key, like its service', async () => {
    const without = mayListSolana({ evm });

    // @ts-expect-error a chain type that may be missing is not typed as listed
    const limit = await without.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET);
    expect(limit).toMatchObject({ ok: false, error: { message: expect.stringContaining(NOT_LISTED) } });
    // @ts-expect-error a service that may be missing is not typed as present
    expect(() => without.spoke.solana).toThrow('solana');
  });

  it('narrows nothing on a union of instance types that list different chains', () => {
    const answer = (sodax: typeof evmAlone | typeof solanaAlone | typeof evmAndSolana, key: SpokeChainKey) => {
      if (isListedChainKey(sodax, key)) {
        const afterYes: Same<typeof key, SpokeChainKey> = true;
        return afterYes;
      }
      const afterNo: Same<typeof key, SpokeChainKey> = true;
      return !afterNo;
    };
    expect(answer(evmAndSolana, ChainKeys.SOLANA_MAINNET)).toBe(true);
    expect(answer(evmAlone, ChainKeys.SOLANA_MAINNET)).toBe(false);
  });

  it('narrows on a union of instance types that list the same chains', () => {
    const answer = (sodax: typeof evmAlone | Sodax<{ evm: typeof evm }, Record<never, never>>, key: SpokeChainKey) => {
      if (!isListedChainKey(sodax, key)) return false;
      const afterYes: Same<typeof key, ListedChainKey<typeof evmAlone>> = true;
      return afterYes;
    };
    expect(answer(evmAlone, ChainKeys.BASE_MAINNET)).toBe(true);
  });

  it('gives a union of instance types the chain keys every member has', () => {
    type Apart = ListedChainKey<typeof evmAlone | typeof solanaAlone>;
    type Within = ListedChainKey<typeof evmAlone | typeof evmAndSolana>;
    const hubAlone: Same<Apart, typeof ChainKeys.SONIC_MAINNET> = true;
    const theSmaller: Same<Within, ListedChainKey<typeof evmAlone>> = true;
    expect([hubAlone, theSmaller, solanaAlone.spoke.isListed(ChainKeys.SOLANA_MAINNET)]).toEqual([true, true, true]);
  });

  it('gives an instance that lists every chain type every chain key, whatever features it lists', () => {
    const everyChain = new Sodax({ chains, features: { swaps } });
    const noFeature = new Sodax({ chains, features: {} });
    const everyKey: [
      Same<ListedChainKey<typeof everyChain>, SpokeChainKey>,
      Same<ListedChainKey<typeof noFeature>, SpokeChainKey>,
      Same<ListedChainKey<typeof everything>, SpokeChainKey>,
      Same<ListedChainKey<typeof everyChain | typeof evmAlone>, ListedChainKey<typeof evmAlone>>,
      Same<ListedChainKey<typeof everything | typeof evmAlone>, ListedChainKey<typeof evmAlone>>,
    ] = [true, true, true, true, true];
    expect(everyKey.every(Boolean)).toBe(true);
    expect([everyChain, noFeature].map(sodax => isListedChainKey(sodax, ChainKeys.SOLANA_MAINNET))).toEqual([
      true,
      true,
    ]);
  });

  it('takes every instance as the type that may list everything, and gives none back as a narrower type', () => {
    type AnyInstance = Sodax<Partial<ChainEntries>, Partial<FeatureEntries>>;
    const any = (sodax: AnyInstance) => sodax;
    const hubAlone: Same<ListedChainKey<AnyInstance>, typeof ChainKeys.SONIC_MAINNET> = true;
    expect(
      [any(everything), any(evmAndSolana), any(evmAlone)].map(sodax => sodax.spoke.isListed(ChainKeys.SOLANA_MAINNET)),
    ).toEqual([true, true, false]);
    // @ts-expect-error a value that may be any instance is not an instance that lists `evm`
    const narrowed: typeof evmAlone = any(evmAlone);
    expect([hubAlone, narrowed === evmAlone]).toEqual([true, true]);
  });

  it('takes any for a record as one that may hold every entry: it accepts every instance', () => {
    type AnyInstance = Sodax<Untyped, Untyped>;
    const widest: Same<AnyInstance, Sodax<Partial<ChainEntries>, Partial<FeatureEntries>>> = true;
    const asked = <S extends AnyInstance>(sodax: S, chainKey: SpokeChainKey) =>
      isListedChainKey(sodax, chainKey) ? chainKey.length : -chainKey.length;
    const answers = [everything, evmAlone].map(sodax => asked(sodax, ChainKeys.SOLANA_MAINNET) > 0);
    expect([widest, ...answers]).toEqual([true, true, false]);
  });

  it('takes an entry typed any as one that may be unset: its chains are not certain, and nothing is narrowed', () => {
    const untypedEntry: Untyped = solana;
    const maybeSolana = new Sodax({ chains: { evm, solana: untypedEntry }, features: { swaps } });
    const evmKeys: Same<ListedChainKey<typeof maybeSolana>, ListedChainKey<typeof evmAlone>> = true;
    const asked = (chainKey: SpokeChainKey) => (isListedChainKey(maybeSolana, chainKey) ? chainKey : chainKey.length);
    // @ts-expect-error the Solana service is not typed as present
    const service = () => maybeSolana.spoke.solana;
    // @ts-expect-error an instance that may list Solana is not one that lists `evm` alone
    const narrower: typeof evmAlone = maybeSolana;
    expect([evmKeys, asked(ChainKeys.SOLANA_MAINNET), typeof service, narrower === maybeSolana]).toEqual([
      true,
      ChainKeys.SOLANA_MAINNET,
      'function',
      true,
    ]);
  });

  it('answers for an instance typed any without narrowing', () => {
    const untyped: Untyped = evmAlone;
    const asked = (chainKey: SpokeChainKey) => (isListedChainKey(untyped, chainKey) ? chainKey : chainKey.length);
    expect([asked(ChainKeys.BASE_MAINNET), asked(ChainKeys.SOLANA_MAINNET)]).toEqual([
      ChainKeys.BASE_MAINNET,
      ChainKeys.SOLANA_MAINNET.length,
    ]);
  });

  it('keeps the members of the spoke of an instance: the class without the services not listed', () => {
    type Unlisted = Exclude<keyof typeof everything.spoke, keyof typeof evmAndSolana.spoke>;
    const services: Same<
      Unlisted,
      'bitcoin' | 'cardano' | 'injective' | 'near' | 'stacks' | 'stellar' | 'sui' | 'ton' | 'tron' | 'xrp' | 'zcash'
    > = true;
    const noOther: Same<keyof typeof everything.spoke, keyof SpokeService> = true;
    expect([services, noOther]).toEqual([true, true]);
  });

  it('does not narrow by a type that states the chain keys of one instance and has the spoke of another', () => {
    type Mixed = Omit<typeof evmAlone, 'spoke'> & Pick<Sodax<Partial<ChainEntries>, Partial<FeatureEntries>>, 'spoke'>;
    const hubOrNot = (sodax: Mixed, chainKey: SpokeChainKey): typeof ChainKeys.SONIC_MAINNET | undefined =>
      // @ts-expect-error the guard answers without narrowing, so the key is still any chain key
      isListedChainKey(sodax, chainKey) ? chainKey : undefined;
    expect(hubOrNot(evmAlone, ChainKeys.BASE_MAINNET)).toBe(ChainKeys.BASE_MAINNET);
  });

  it('answers in code that is generic over the chains record, without narrowing', () => {
    const asked = <C extends Partial<ChainEntries>>(
      sodax: Sodax<C, { swaps: typeof swaps }>,
      chainKey: SpokeChainKey,
    ) => {
      const ofThatType: ListedChainKey<typeof sodax> | undefined = undefined;
      const answer: boolean = isListedChainKey(sodax, chainKey);
      // @ts-expect-error the chain keys are not known before the record is, so no chain but the hub is accepted
      const unknownYet = () => sodax.spoke.getLimit('0x', ChainKeys.BASE_MAINNET);
      return [answer, sodax.spoke.isListed(chainKey), ofThatType ?? typeof unknownYet];
    };
    expect(asked(evmAlone, ChainKeys.SOLANA_MAINNET)).toEqual([false, false, 'function']);
    expect(asked(evmAndSolana, ChainKeys.SOLANA_MAINNET)).toEqual([true, true, 'function']);
  });

  it('gives a union of instance types that list different chains no single method to call', () => {
    type OnBase = Parameters<typeof evmAlone.swaps.swap<typeof ChainKeys.BASE_MAINNET>>[0];
    const swapOnEither = (sodax: typeof evmAlone | typeof evmAndSolana, params: OnBase) =>
      // @ts-expect-error each member types `swap` by its own chains, and the compiler cannot join the two
      sodax.swaps.swap(params);
    const sharedSwaps = (sodax: typeof evmAlone | typeof evmAndSolana): SwapService<ListedChainKey<typeof evmAlone>> =>
      sodax.swaps;
    const swapOnShared = (sodax: typeof evmAlone | typeof evmAndSolana, params: OnBase) =>
      sharedSwaps(sodax).swap(params);
    expect([typeof swapOnEither, typeof swapOnShared]).toEqual(['function', 'function']);
    expect(sharedSwaps(evmAndSolana)).toBe(evmAndSolana.swaps);
  });

  it('narrows nothing on an instance built from an optional chain entry, which may list it', () => {
    const withSolana = mayListSolana({ evm, solana });
    const answer = (key: SpokeChainKey) => {
      if (!isListedChainKey(withSolana, key)) return false;
      const afterYes: Same<typeof key, SpokeChainKey> = true;
      return afterYes;
    };
    expect(answer(ChainKeys.SOLANA_MAINNET)).toBe(true);
    expect(answer(ChainKeys.STELLAR_MAINNET)).toBe(false);
  });

  it('follows the type of `chains`: a record that holds more entries than its type names lists more', () => {
    const both = { evm, solana };
    const evmByType: { evm: typeof evm } = both;
    const sodax = new Sodax({ chains: evmByType, features: { swaps } });
    expect(isListedChainKey(sodax, ChainKeys.SOLANA_MAINNET)).toBe(true);
  });

  it('narrows nothing on a type that is not an instance type, whatever chains its calls take', () => {
    const answer = (sodax: { spoke: Pick<typeof evmAlone.spoke, 'isListed' | 'getLimit'> }, key: SpokeChainKey) => {
      if (!isListedChainKey(sodax, key)) return false;
      const afterYes: Same<typeof key, SpokeChainKey> = true;
      return afterYes;
    };
    expect(answer(everything, ChainKeys.SOLANA_MAINNET)).toBe(true);
  });

  it('keeps the chain key after a no on a type whose calls take every chain', () => {
    const keyLength = (sodax: { spoke: Pick<SpokeService, 'isListed' | 'getLimit'> }, key: SpokeChainKey) =>
      isListedChainKey(sodax, key) ? 0 : key.length;
    expect(keyLength(evmAlone, ChainKeys.SOLANA_MAINNET)).toBe(ChainKeys.SOLANA_MAINNET.length);
  });

  it('answers without narrowing where the type says nothing of chain keys', () => {
    const answerAlone = { spoke: { isListed: (key: SpokeChainKey) => evmAlone.spoke.isListed(key) } };
    const keyLength = (key: SpokeChainKey) => (isListedChainKey(answerAlone, key) ? 0 : key.length);
    expect(keyLength(ChainKeys.BASE_MAINNET)).toBe(0);
    expect(keyLength(ChainKeys.SOLANA_MAINNET)).toBe(ChainKeys.SOLANA_MAINNET.length);
  });
});
