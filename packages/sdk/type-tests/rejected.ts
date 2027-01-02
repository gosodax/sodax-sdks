// What the compiler must refuse. Each line under `@ts-expect-error` fails to compile, or this file does.
// Compiled against the built package, as an app compiles: `pnpm check:type-tests`, on TypeScript 5.0 and this repository's.
import {
  ChainKeys,
  EvmSpokeService,
  Sodax,
  isListedChainKey,
  type ListedChainKey,
  type SodaxOptions,
  type SpokeChainKey,
  type SwapActionParams,
  SwapService,
  type SwapServiceConstructorParams,
} from '@sodax/sdk';
import type { chains, features } from '@sodax/sdk/all';
import { evm } from '@sodax/sdk/chains/evm';
import { solana } from '@sodax/sdk/chains/solana';
import { SponsoringService, sponsoring } from '@sodax/sdk/features/sponsoring';
import { staking } from '@sodax/sdk/features/staking';
import { SwapService as SwapServiceClass, swaps } from '@sodax/sdk/features/swaps';

const RPC_URL = 'https://rpc.example';
const listed = new Sodax({ chains: { evm }, features: { swaps } });

// @ts-expect-error a feature that is not listed is not on the instance
listed.moneyMarket;
// @ts-expect-error a chain service that is not listed is not on `spoke`
listed.spoke.solana;

const TOKEN = '0x0000000000000000000000000000000000000000';
// @ts-expect-error a call does not act on a chain whose chain type is not listed
listed.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET);
// @ts-expect-error a feature's own `spoke` is the instance's, typed for the same chains
listed.swaps.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET);
// @ts-expect-error a swap does not start on a chain whose chain type is not listed
listed.swaps.swap<typeof ChainKeys.SOLANA_MAINNET>;
declare const fromARoute: SpokeChainKey;
// @ts-expect-error a chain key that arrives at run time is narrowed with `isListedChainKey` first
listed.spoke.getLimit(TOKEN, fromARoute);
declare const oneOfTwo: typeof listed | Sodax<{ solana: typeof solana }, { swaps: typeof swaps }>;
// @ts-expect-error a union of instance types that list different chains narrows nothing
if (isListedChainKey(oneOfTwo, fromARoute)) listed.spoke.getLimit(TOKEN, fromARoute);
declare const mixed: Omit<typeof listed, 'spoke'> &
  Pick<Sodax<Partial<typeof chains>, Partial<typeof features>>, 'spoke'>;
// @ts-expect-error a type that states the chain keys of one instance and has the spoke of another narrows nothing
if (isListedChainKey(mixed, fromARoute)) listed.spoke.getLimit(TOKEN, fromARoute);
const inGenericCode = <C extends { evm: typeof evm }>(sodax: Sodax<C, { swaps: typeof swaps }>) =>
  // @ts-expect-error code generic over the `chains` record does not know its chain keys: it takes a service typed for its chains
  sodax.spoke.getLimit(TOKEN, ChainKeys.BASE_MAINNET);
inGenericCode(listed);
// What an untyped import of a chain entry gives.
declare const untypedEntry: any;
const maybeSolana = new Sodax({ chains: { evm, solana: untypedEntry }, features: { swaps } });
// @ts-expect-error an entry typed `any` may be unset, so the guard narrows nothing
if (isListedChainKey(maybeSolana, fromARoute)) listed.spoke.getLimit(TOKEN, fromARoute);
// @ts-expect-error and its chain service is not typed as present
maybeSolana.spoke.solana;
declare const onBase: SwapActionParams<typeof ChainKeys.BASE_MAINNET>;
// @ts-expect-error a union of instance types that list different chains has no single `swap` to call
oneOfTwo.swaps.swap(onBase);
const needsEverySwap = (service: SwapService) => service;
// @ts-expect-error a service typed for the listed chains is not the service of an instance that lists everything
needsEverySwap(listed.swaps);
const listedSwapParams: SwapServiceConstructorParams<ListedChainKey<typeof listed>> = listed.swaps;
// @ts-expect-error params that hold a spoke for the listed chains build no service for every chain
needsEverySwap(new SwapServiceClass<SpokeChainKey>(listedSwapParams));
const needsSolanaSpoke = (spoke: Sodax<{ evm: typeof evm; solana: typeof solana }, { swaps: typeof swaps }>['spoke']) =>
  spoke;
// @ts-expect-error a spoke that lists fewer chain types is refused
needsSolanaSpoke(listed.spoke);
// @ts-expect-error and so is the same spoke read from a feature
needsSolanaSpoke(listed.swaps.spoke);
const sponsoringParts = { config: listed.config, api: listed.backendApi };
// @ts-expect-error `sodax.spoke` of an instance that leaves `stellar` out has no Stellar service to build sponsoring on
new SponsoringService({ ...sponsoringParts, spoke: listed.spoke });
// @ts-expect-error the spoke of a feature has that service in its type, and does not act on Stellar
new SponsoringService({ ...sponsoringParts, spoke: listed.swaps.spoke });
// @ts-expect-error the record of an MPC-relay source is read through its chain type, which is not listed
listed.swaps.getDetailedStatus({ srcChainKey: ChainKeys.TRON_MAINNET, srcTxHash: '' });
const stakesOnEvm = new Sodax({ chains: { evm }, features: { staking } });
const needsSolanaStaking = (
  service: Sodax<{ evm: typeof evm; solana: typeof solana }, { staking: typeof staking }>['staking'],
) => service;
// @ts-expect-error a service typed for fewer chains is refused where one typed for more is required
needsSolanaStaking(stakesOnEvm.staking);
declare const stateless: Omit<typeof listed, '~listedChainKeys'>;
const needsEvm = (sodax: typeof listed) => sodax.swaps;
// @ts-expect-error a type that does not state its chain keys is not an instance type
needsEvm(stateless);
// @ts-expect-error an instance type is exact: one that lists more is refused where an app's own type is required
needsEvm(new Sodax({ chains: { evm, solana }, features: { swaps } }));
declare const anyInstance: Sodax<Partial<typeof chains>, Partial<typeof features>>;
// @ts-expect-error a value that may be any instance is not an instance that lists `evm`
needsEvm(anyInstance);
declare const oneOfTwoRecords: { evm: typeof evm } | { solana: typeof solana };
const fromEither = new Sodax({ chains: oneOfTwoRecords, features: { swaps } });
// @ts-expect-error a chain type that only one member of a union of records lists is not typed as listed
fromEither.spoke.getLimit(TOKEN, ChainKeys.SOLANA_MAINNET);
declare const forAnyChain: SwapActionParams<SpokeChainKey>;
// @ts-expect-error params typed for any chain key stay wide; an app types them by its own chain keys
listed.swaps.swap(forAnyChain);

// @ts-expect-error an entry sits under its own name
new Sodax({ chains: { evm: solana }, features: {} });
// @ts-expect-error `cosmos` is no chain type
new Sodax({ chains: { evm, cosmos: evm }, features: {} });
// @ts-expect-error `lending` is no feature
new Sodax({ chains: {}, features: { swaps, lending: swaps } });
// @ts-expect-error a chain type is not a feature
new Sodax({ chains: {}, features: { evm } });
// @ts-expect-error a feature is not a chain type
new Sodax({ chains: { swaps }, features: {} });
// @ts-expect-error sponsoring needs the chain type stellar beside it
new Sodax({ chains: { evm }, features: { sponsoring } });

// @ts-expect-error `chains` is required
new Sodax({ features: { swaps } });
// @ts-expect-error `features` is required
new Sodax({ chains: { evm } });
// @ts-expect-error `chains` and `features` are required
new Sodax();

// @ts-expect-error the v2 settings of a chain go on the entry of its chain type
new Sodax({ chains: { [ChainKeys.BASE_MAINNET]: { rpcUrl: RPC_URL } }, features: {} });
// @ts-expect-error the v2 key `swaps` moved onto the swaps entry
new Sodax({ chains: {}, features: {}, swaps: { useBackendSubmitTx: false } });
// @ts-expect-error a Solana chain is no setting of the EVM entry
evm.with({ [ChainKeys.SOLANA_MAINNET]: { rpcUrl: RPC_URL } });
// @ts-expect-error `positionFactory` is a setting of leverageYield, not of swaps
swaps.with({ positionFactory: '0x0000000000000000000000000000000000000000' });

const needsEverything = (sodax: Sodax): Sodax => sodax;
// @ts-expect-error an instance that lists less is not the instance that lists everything
needsEverything(listed);

declare const unseen: SodaxOptions<Partial<typeof chains>, Partial<typeof features>>;
// @ts-expect-error nothing that might be missing is typed as present
new Sodax(unseen).swaps;

// @ts-expect-error a feature's class is a type here; its value comes from '@sodax/sdk/features/swaps'
SwapService.name;
// @ts-expect-error a chain type's class is a type here; its value comes from '@sodax/sdk/chains/evm'
EvmSpokeService.name;
