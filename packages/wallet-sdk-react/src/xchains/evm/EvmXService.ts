import { XService } from '@/core/XService.js';
import { EVM_DEFAULT_PERSIST_KEY } from '@/constants.js';
import { ChainKeys, getEvmChainKeyByChainId, type XToken } from '@sodax/types';
import type { EvmTypeConfig } from '@/types/config.js';
import { getRpcUrl, getWagmiChainId, isNativeToken } from '@/utils/index.js';

import { type Address, type Chain, defineChain, erc20Abi } from 'viem';
import { getPublicClient } from 'wagmi/actions';
import {
  type Config,
  type CreateConnectorFn,
  createConfig,
  http,
  createStorage,
  cookieStorage,
  cookieToInitialState,
  type State,
} from 'wagmi';
import {
  mainnet,
  avalanche,
  base,
  optimism,
  polygon,
  arbitrum,
  bsc,
  sonic,
  lightlinkPhoenix,
  redbellyMainnet,
  kaia,
  hedera,
} from 'wagmi/chains';
type WagmiOptions = {
  reconnectOnMount?: boolean;
  ssr?: boolean;
  /**
   * Base key for wagmi's state cookie (`<persistKey>.store`); SSR server and client must use the same one.
   *
   * @default 'sodax'
   */
  persistKey?: string;
};

// Hedera's relay reports HBAR in 18-decimal weibar, but the token has 8 decimals. The inverse of `scaleNativeMsgValue`
// in the SDK's EvmSpokeService.
const HEDERA_NATIVE_BALANCE_SCALE = 10n ** 10n;

// Not in viem's chain list.
export const hyper = /*#__PURE__*/ defineChain({
  id: 999,
  name: 'HyperEVM',
  nativeCurrency: {
    decimals: 18,
    name: 'HYPE',
    symbol: 'HYPE',
  },
  rpcUrls: {
    default: { http: ['https://rpc.hyperliquid.xyz/evm'] },
  },
  blockExplorers: {
    default: {
      name: 'HyperEVMScan',
      url: 'https://hyperevmscan.io/',
    },
  },
  contracts: {
    multicall3: {
      address: '0xcA11bde05977b3631167028862bE2a173976CA11',
      blockCreated: 13051,
    },
  },
});

// Monad mainnet is absent from the pinned `wagmi/chains`, which only carries its testnet.
export const monad = /*#__PURE__*/ defineChain({
  id: 143,
  name: 'Monad',
  nativeCurrency: { decimals: 18, name: 'Monad', symbol: 'MON' },
  rpcUrls: { default: { http: ['https://rpc.monad.xyz'] } },
  blockExplorers: { default: { name: 'MonadScan', url: 'https://monadscan.com/' } },
  contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } },
});

// Not in viem's chain list.
export const robinhoodChain = /*#__PURE__*/ defineChain({
  id: 4663,
  name: 'Robinhood Chain',
  nativeCurrency: {
    decimals: 18,
    name: 'Ether',
    symbol: 'ETH',
  },
  rpcUrls: {
    default: { http: ['https://rpc.mainnet.chain.robinhood.com'] },
  },
  blockExplorers: {
    default: {
      name: 'Blockscout',
      url: 'https://robinhoodchain.blockscout.com',
    },
  },
});

/** The EVM chains every SODAX wagmi config carries. */
export const SODAX_EVM_CHAINS = [
  mainnet,
  avalanche,
  arbitrum,
  base,
  bsc,
  sonic,
  optimism,
  polygon,
  hyper,
  lightlinkPhoenix,
  kaia,
  redbellyMainnet,
  hedera,
  monad,
  robinhoodChain,
] as const satisfies readonly [Chain, ...Chain[]];

/** RPC URL per chain id: the partner's override, else the chain default. Shared so reads and wallet sends agree. */
export function resolveEvmRpcUrls(evmChains?: EvmTypeConfig['chains']): Record<number, string> {
  const urls: Record<number, string> = {};
  for (const chain of SODAX_EVM_CHAINS) {
    const key = getEvmChainKeyByChainId(chain.id);
    urls[chain.id] = getRpcUrl(key ? evmChains?.[key] : undefined) ?? chain.rpcUrls.default.http[0];
  }
  return urls;
}

export const createWagmiConfig = (
  evmChains?: EvmTypeConfig['chains'],
  options?: WagmiOptions & { connectors?: CreateConnectorFn[] },
): Config => {
  const rpcUrls = resolveEvmRpcUrls(evmChains);
  return createConfig({
    chains: SODAX_EVM_CHAINS,
    connectors: options?.connectors ?? [],
    // When wagmi hydrates, not whether the app is SSR: `false` reconnects during render and trips React's "setState
    // during render" warning (issue #129).
    ssr: options?.ssr ?? true,
    transports: {
      [mainnet.id]: http(rpcUrls[mainnet.id]),
      [avalanche.id]: http(rpcUrls[avalanche.id]),
      [arbitrum.id]: http(rpcUrls[arbitrum.id]),
      [base.id]: http(rpcUrls[base.id]),
      [bsc.id]: http(rpcUrls[bsc.id]),
      [sonic.id]: http(rpcUrls[sonic.id]),
      [optimism.id]: http(rpcUrls[optimism.id]),
      [polygon.id]: http(rpcUrls[polygon.id]),
      [hyper.id]: http(rpcUrls[hyper.id]),
      [lightlinkPhoenix.id]: http(rpcUrls[lightlinkPhoenix.id]),
      [redbellyMainnet.id]: http(rpcUrls[redbellyMainnet.id]),
      [kaia.id]: http(rpcUrls[kaia.id]),
      [hedera.id]: http(rpcUrls[hedera.id]),
      [monad.id]: http(rpcUrls[monad.id]),
      [robinhoodChain.id]: http(rpcUrls[robinhoodChain.id]),
    },
    storage: createStorage({
      storage: cookieStorage,
      key: options?.persistKey ?? EVM_DEFAULT_PERSIST_KEY,
    }),
  });
};

/**
 * Returns `undefined` for a malformed cookie, where wagmi's `cookieToInitialState` would throw during SSR. Not
 * validation: a well-formed forged cookie still passes.
 */
export function tryCookieToInitialState(config: Config, cookie: string | null | undefined): State | undefined {
  try {
    return cookieToInitialState(config, cookie ?? undefined);
  } catch {
    return undefined;
  }
}

export class EvmXService extends XService {
  private static instance: EvmXService;
  public wagmiConfig: Config | undefined;

  private constructor() {
    super('EVM');
  }

  public static getInstance(): EvmXService {
    if (!EvmXService.instance) {
      EvmXService.instance = new EvmXService();
    }
    return EvmXService.instance;
  }

  async _getTokenBalance(address: string | undefined, chainId: number, tokenAddress: string): Promise<bigint> {
    const publicClient = getPublicClient(this.wagmiConfig as Config, { chainId: chainId });
    if (!publicClient) throw new Error('Public client not found');
    const balance = await publicClient.readContract({
      abi: erc20Abi,
      address: tokenAddress as `0x${string}`,
      functionName: 'balanceOf',
      args: [address as `0x${string}`],
    });
    return balance || 0n;
  }

  async _getChainBalance(address: string | undefined, chainId: number) {
    const balance = await getPublicClient(this.wagmiConfig as Config, { chainId: chainId })?.getBalance({
      address: address as Address,
    });
    return balance || 0n;
  }

  override async getBalance(address: string | undefined, xToken: XToken): Promise<bigint> {
    if (!address) return 0n;
    if (!this.wagmiConfig) return 0n;

    const chainId = getWagmiChainId(xToken.chainKey);

    if (isNativeToken(xToken)) {
      const balance = await this._getChainBalance(address, chainId);
      if (xToken.chainKey === ChainKeys.HEDERA_MAINNET) {
        return balance / HEDERA_NATIVE_BALANCE_SCALE;
      }
      return balance;
    }

    throw new Error(`Unsupported token: ${xToken.symbol}`);
  }

  override async getBalances(address: string | undefined, xTokens: XToken[]) {
    if (!address) return {};
    if (!this.wagmiConfig) return {};

    const nativeTokenBalancePromises = xTokens
      .filter(xToken => isNativeToken(xToken))
      .map(async xToken => {
        const balance = await this.getBalance(address, xToken);
        return { symbol: xToken.symbol, address: xToken.address, balance };
      });

    const nativeTokenBalances = await Promise.all(nativeTokenBalancePromises);
    const tokenMap: Record<string, bigint> = nativeTokenBalances.reduce<Record<string, bigint>>(
      (map, { address, balance }) => {
        if (balance) map[address] = balance;
        return map;
      },
      {},
    );

    const nonNativeXTokens = xTokens.filter(xToken => !isNativeToken(xToken));
    const firstToken = xTokens[0];
    if (!firstToken) return tokenMap;
    const chainKey = firstToken.chainKey;
    const viemChain: Chain = this.wagmiConfig.chains.find(chain => chain.id === getWagmiChainId(chainKey)) as Chain;
    const chainId = getWagmiChainId(chainKey);

    const publicClient = getPublicClient(this.wagmiConfig, { chainId: chainId });
    if (!publicClient) throw new Error('Public client not found');

    if (viemChain?.contracts?.multicall3) {
      const result = await publicClient.multicall({
        contracts: nonNativeXTokens.map(token => ({
          abi: erc20Abi,
          address: token.address as `0x${string}`,
          functionName: 'balanceOf',
          args: [address],
        })),
      });

      return nonNativeXTokens.reduce((acc, token, index) => {
        const resultValue = result?.[index]?.result;
        acc[token.address] = resultValue !== undefined && resultValue !== null ? BigInt(resultValue) : 0n;
        return acc;
      }, tokenMap);
    }

    const nonNativeTokenBalances: bigint[] = await Promise.all(
      nonNativeXTokens.map(token => this._getTokenBalance(address, chainId, token.address)),
    );

    return nonNativeXTokens.reduce((acc, token, idx) => {
      acc[token.address] = nonNativeTokenBalances[idx] ?? 0n;
      return acc;
    }, tokenMap);
  }
}
