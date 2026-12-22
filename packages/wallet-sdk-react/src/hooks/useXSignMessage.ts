import { useMutation, type UseMutationResult } from '@tanstack/react-query';
import type { ChainType } from '@sodax/types';
import { useXWalletStore } from '@/useXWalletStore.js';

type SignMessageReturnType = `0x${string}` | Uint8Array | string | undefined;

export type XSignMessageVariables = {
  xChainType: ChainType;
  message: string;
};

/**
 * Mutation that signs a message with the connected wallet. The signature format varies by chain (hex for EVM and Tron,
 * base64 for Stellar, Solana and Sui); `undefined`, with a warning, for NEAR and Stacks, which do not sign.
 *
 * @see {@link https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/docs/SIGN_MESSAGE.md | Sign Message}
 */
export function useXSignMessage(): UseMutationResult<SignMessageReturnType, Error, XSignMessageVariables, unknown> {
  const actionsRegistry = useXWalletStore(state => state.chainActions);

  return useMutation({
    mutationFn: async ({ xChainType, message }: XSignMessageVariables) => {
      const chainActions = actionsRegistry[xChainType];
      if (!chainActions?.signMessage) {
        console.warn(`[useXSignMessage] signMessage not supported for chain "${xChainType}"`);
        return undefined;
      }
      return await chainActions.signMessage(message);
    },
  });
}
