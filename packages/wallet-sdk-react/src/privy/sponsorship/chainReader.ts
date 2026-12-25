import { type Chain, createPublicClient, hexToBigInt, http, isAddress, isHex } from 'viem';
import type { PrivySourceContext } from '@/providers/evm/privySource.js';
import { SODAX_EVM_CHAINS } from '@/xchains/evm/EvmXService.js';
import type { ChainReads } from './sponsoredSend.js';

/** Raw reads from each chain's RPC (the URL `buildPrivyConfig` gives the wallet), never from the wallet. */
export function createChainReader(rpcUrls: PrivySourceContext['rpcUrls']): (chainId: number) => ChainReads {
  const readers = new Map<number, ChainReads>();
  return chainId => {
    const reader = readers.get(chainId) ?? chainReads(chainId, rpcUrls[chainId]);
    readers.set(chainId, reader);
    return reader;
  };
}

function chainReads(chainId: number, rpcUrl: string | undefined): ChainReads {
  const chain: Chain | undefined = SODAX_EVM_CHAINS.find(known => known.id === chainId);
  if (!chain) {
    const fail = () => Promise.reject(new Error(`No EVM chain ${chainId} in this SDK.`));
    return { getBlockNumber: fail, getTransactionReceipt: fail, getTransaction: fail };
  }
  const rpc = createPublicClient({ chain, transport: http(rpcUrl) });
  // Whether the RPC serves this chain. A wrong chain is kept as the answer; a failed read is asked again.
  let check: Promise<void> | undefined;
  // Every read waits for it, so an RPC of another network fails the head read and nothing is sent.
  const checkChain = () => {
    check ??= rpc.request({ method: 'eth_chainId' }).then(
      served => {
        if (Number(served) !== chainId) throw new Error(`The RPC for chain ${chainId} serves chain ${served}.`);
      },
      (error: unknown) => {
        check = undefined;
        throw error;
      },
    );
    return check;
  };
  return {
    // Raw requests: viem's getBlockNumber caches the head, and its receipt read throws until the receipt exists.
    getBlockNumber: async () => {
      await checkChain();
      return hexToBigInt(await rpc.request({ method: 'eth_blockNumber' }));
    },
    getTransactionReceipt: async hash => {
      await checkChain();
      return rpc.request({ method: 'eth_getTransactionReceipt', params: [hash] });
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
}
