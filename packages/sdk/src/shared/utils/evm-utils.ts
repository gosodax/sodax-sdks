import { encodeAbiParameters } from 'viem';
import type { IEvmWalletProvider, EvmRawTransactionReceipt, Hex, EvmContractCall } from '@sodax/types';
import { CONTRACT_CALLS } from './contractCalls.js';

export function encodeContractCalls(calls: EvmContractCall[]): Hex {
  return encodeAbiParameters(CONTRACT_CALLS, [calls.map(v => [v.address, v.value, v.data] as const)]);
}

export async function waitForTransactionReceipt(
  hash: Hex,
  provider: IEvmWalletProvider,
): Promise<EvmRawTransactionReceipt> {
  return provider.waitForTransactionReceipt(hash);
}
