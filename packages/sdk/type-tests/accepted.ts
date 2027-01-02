// What the compiler must accept, as an app writes it.
import {
  ChainKeys,
  Sodax,
  isListedChainKey,
  type EvmSpokeService,
  type ListedChainKey,
  type SodaxOptions,
  type SpokeChainKey,
  type SpokeService,
  type SwapActionParams,
  type SwapService,
} from '@sodax/sdk';
import { chains, features } from '@sodax/sdk/all';
import { evm } from '@sodax/sdk/chains/evm';
import { solana } from '@sodax/sdk/chains/solana';
import { stellar } from '@sodax/sdk/chains/stellar';
import { SponsoringService, sponsoring } from '@sodax/sdk/features/sponsoring';
import { swaps } from '@sodax/sdk/features/swaps';

const options: SodaxOptions = { chains, features };
const everything: Sodax = new Sodax(options);
const withSettings: Sodax = new Sodax({
  chains: { ...chains, solana: solana.with({ [ChainKeys.SOLANA_MAINNET]: { rpcUrl: 'https://rpc.example' } }) },
  features: { ...features, swaps: swaps.with({ useBackendSubmitTx: false }) },
  hub: { rpcUrl: 'https://rpc.example' },
});

const listed = new Sodax({ chains: { evm }, features: { swaps } });
const swapService: SwapService<ListedChainKey<typeof listed>> = listed.swaps;
const v2SwapService: SwapService = everything.swaps;
const takesListedSpoke = (spoke: typeof listed.spoke) => spoke;
const listedSpokes = [
  takesListedSpoke(listed.spoke),
  takesListedSpoke(listed.swaps.spoke),
  takesListedSpoke(everything.spoke),
];
const everyChain = new Sodax({ chains, features: { swaps } });
const anyChainKey: ListedChainKey<typeof everyChain> = ChainKeys.SOLANA_MAINNET;
const anyInstance = (sodax: Sodax<Partial<typeof chains>, Partial<typeof features>>) => sodax;
const anyInstances = [anyInstance(everything), anyInstance(everyChain), anyInstance(listed)];
// Every member of the v2 type, and no other: a class that implements `Sodax` compiles as it did.
const v2Members: Record<keyof Sodax, boolean> = {
  instanceConfig: true,
  swaps: true,
  moneyMarket: true,
  migration: true,
  backendApi: true,
  api: true,
  bridge: true,
  staking: true,
  partners: true,
  recovery: true,
  dex: true,
  sponsoring: true,
  leverageYield: true,
  config: true,
  hubProvider: true,
  spoke: true,
  initialize: true,
};
const evmService: EvmSpokeService = listed.spoke.evm;
const sameType: Sodax<{ evm: typeof evm }, { swaps: typeof swaps }> = listed;

const TOKEN = '0x0000000000000000000000000000000000000000';
const ownChainKey: ListedChainKey<typeof listed> = ChainKeys.BASE_MAINNET;
const hubChainKey: ListedChainKey<typeof listed> = ChainKeys.SONIC_MAINNET;
const fromARoute = (chainKey: SpokeChainKey) =>
  isListedChainKey(listed, chainKey) ? listed.spoke.getLimit(TOKEN, chainKey) : undefined;
const onAnyChain = (chainKey: SpokeChainKey) => everything.spoke.getLimit(TOKEN, chainKey);
const needsEvm = (sodax: typeof listed) => sodax.swaps;
const swapOnOwnChain = (vars: SwapActionParams<ListedChainKey<typeof listed>>) => swapWith(listed.swaps, vars);
const notNarrowed = (chainKey: SpokeChainKey) => (isListedChainKey(everything, chainKey) ? 0 : chainKey.length);
const notNarrowedByItsCalls = (
  sodax: { spoke: Pick<SpokeService, 'isListed' | 'getLimit'> },
  chainKey: SpokeChainKey,
) => (isListedChainKey(sodax, chainKey) ? 0 : chainKey.length);
const onOwnSpoke = listed.swaps.spoke.getLimit(TOKEN, ChainKeys.BASE_MAINNET);
const statusFromSolana = () => listed.swaps.getDetailedStatus({ srcChainKey: ChainKeys.SOLANA_MAINNET, srcTxHash: '' });
const swapWith = (
  service: SwapService<ListedChainKey<typeof listed>>,
  vars: SwapActionParams<ListedChainKey<typeof listed>>,
) => service.swap(vars);
const swapOnEverything = (vars: SwapActionParams<ListedChainKey<typeof listed>>) => swapWith(everything.swaps, vars);
type ListsMore = Sodax<{ evm: typeof evm; solana: typeof solana }, { swaps: typeof swaps }>;
const sharedSwaps = (sodax: typeof listed | ListsMore): SwapService<ListedChainKey<typeof listed>> => sodax.swaps;

const hubOnly = new Sodax({ chains: {}, features: {} });
const sponsored = new Sodax({ chains: { stellar }, features: { sponsoring } });
const sponsoringByHand = [sponsored.spoke, everything.spoke, everything.swaps.spoke].map(
  spoke => new SponsoringService({ config: sponsored.config, api: sponsored.backendApi, spoke }),
);
// What an app that types its instance `any` holds.
type Untyped = any;
const anyTyped: Sodax<Untyped, Untyped>[] = [everything, listed];
const untypedAsked = (sodax: Untyped, chainKey: SpokeChainKey) =>
  isListedChainKey(sodax, chainKey) ? chainKey.length : -chainKey.length;
const inGenericCode = <C extends Partial<typeof chains>>(
  sodax: Sodax<C, { swaps: typeof swaps }>,
  chainKey: SpokeChainKey,
): [boolean, ListedChainKey<typeof sodax> | undefined] => [
  isListedChainKey(sodax, chainKey) && sodax.spoke.isListed(chainKey),
  undefined,
];

export const accepted = [
  everything,
  withSettings,
  swapService,
  v2SwapService,
  listedSpokes,
  sponsoringByHand,
  anyTyped,
  untypedAsked,
  inGenericCode,
  anyChainKey,
  anyInstances,
  v2Members,
  evmService,
  sameType,
  ownChainKey,
  hubChainKey,
  fromARoute,
  onAnyChain,
  notNarrowed,
  notNarrowedByItsCalls,
  onOwnSpoke,
  statusFromSolana,
  swapOnEverything,
  sharedSwaps,
  swapOnOwnChain,
  needsEvm(listed),
  listed.swaps.swap<typeof ChainKeys.BASE_MAINNET>,
  listed.swaps.swap<typeof ChainKeys.SONIC_MAINNET>,
  hubOnly.hubProvider,
  sponsored.sponsoring,
];
