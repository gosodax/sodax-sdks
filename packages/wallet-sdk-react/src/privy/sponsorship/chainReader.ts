import {
  type Chain,
  createPublicClient,
  hexToBigInt,
  http,
  type HttpTransport,
  isAddress,
  isHex,
  numberToHex,
  type PublicClient,
} from 'viem';
import type { PrivySourceContext } from '@/providers/evm/privySource.js';
import { SODAX_EVM_CHAINS } from '@/xchains/evm/EvmXService.js';
import type { ChainReads } from './sponsoredSend.js';

/** Raw reads from each chain's RPC (the URL `buildPrivyConfig` gives the wallet), never from the wallet. */
export function createChainReader(rpcUrls: PrivySourceContext['rpcUrls']): (chainId: number) => ChainReads {
  const clients = new Map<number, PublicClient<HttpTransport, Chain>>();
  // Per chain, whether its RPC serves that chain. A wrong chain is kept as the answer; a failed read is asked again.
  const chainChecks = new Map<number, Promise<void>>();

  return chainId => {
    const chain: Chain | undefined = SODAX_EVM_CHAINS.find(known => known.id === chainId);
    if (!chain) {
      const fail = () => Promise.reject(new Error(`No EVM chain ${chainId} in this SDK.`));
      return { getBlockNumber: fail, getLogs: fail, getTransaction: fail };
    }
    const rpc =
      clients.get(chainId) ??
      createPublicClient({ chain, transport: http(rpcUrls[chainId] || chain.rpcUrls.default.http[0]) });
    clients.set(chainId, rpc);
    // Every read waits for it, so an RPC of another network fails the head read and nothing is sent.
    const checkChain = () => {
      let check = chainChecks.get(chainId);
      if (!check) {
        check = rpc.request({ method: 'eth_chainId' }).then(
          served => {
            if (Number(served) !== chainId) throw new Error(`The RPC for chain ${chainId} serves chain ${served}.`);
          },
          (error: unknown) => {
            chainChecks.delete(chainId);
            throw error;
          },
        );
        chainChecks.set(chainId, check);
      }
      return check;
    };
    return {
      // Raw requests: viem's getBlockNumber caches the head, and its getLogs formats the logs.
      getBlockNumber: async () => {
        await checkChain();
        return hexToBigInt(await rpc.request({ method: 'eth_blockNumber' }));
      },
      getLogs: async filter => {
        await checkChain();
        return rpc.request({
          method: 'eth_getLogs',
          params: [
            {
              address: [...filter.address],
              topics: [...filter.topics],
              fromBlock: numberToHex(filter.fromBlock),
              toBlock: 'latest',
            },
          ],
        });
      },
      getTransaction: async hash => {
        await checkChain();
        const transaction = await rpc.request({ method: 'eth_getTransactionByHash', params: [hash] });
        const to: unknown = transaction?.to;
        const input: unknown = transaction?.input;
        if (!isHex(input)) return undefined;
        if (to === null) return { to, input };
        return typeof to === 'string' && isAddress(to, { strict: false }) ? { to, input } : undefined;
      },
    };
  };
}
