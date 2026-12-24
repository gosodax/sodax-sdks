// biome-ignore-all lint/correctness/useHookAtTopLevel: wagmi hooks require WagmiProvider; EVM slot omitted when evmEnabled is false and config is immutable after mount
import { useCallback, useMemo } from 'react';
import { useAccount, useSwitchChain } from 'wagmi';
import { baseChainInfo, type SpokeChainKey } from '@sodax/types';
import { getXChainType } from '@/actions/index.js';
import { InjectiveXService } from '@/xchains/injective/index.js';
import { useXService } from '@/hooks/useXService.js';
import { useIsChainEnabled } from '@/context/WalletConfigContext.js';
import useEthereumChainId from './useEthereumChainId.js';
import { mainnet } from 'viem/chains';
import type { EIP1193Provider } from 'viem';
import { Wallet } from '@sodax/injective-sdk/wallet';
import { assert, hasFunctionProperty, isRecord } from '@/shared/guards.js';

export type UseEvmSwitchChainOptions = {
  xChainId: SpokeChainKey;
};

export type UseEvmSwitchChainReturn = {
  isWrongChain: boolean;
  handleSwitchChain: () => void;
};

const EVM_DISABLED_RESULT: UseEvmSwitchChainReturn = { isWrongChain: false, handleSwitchChain: () => {} };

const isEip1193Provider = (value: unknown): value is EIP1193Provider => {
  return isRecord(value) && hasFunctionProperty(value, 'request') && hasFunctionProperty(value, 'on');
};

const getInjectedEthereumProvider = (): EIP1193Provider => {
  const maybeEthereum = (window as unknown as Record<string, unknown>).ethereum;
  assert(isEip1193Provider(maybeEthereum), '[useEvmSwitchChain] window.ethereum is not an EIP-1193 provider');
  return maybeEthereum;
};

const ETHEREUM_CHAIN_ID_HEX = '0x1';

export const switchEthereumChain = async (): Promise<unknown> => {
  const metamaskProvider = getInjectedEthereumProvider();

  return await Promise.race([
    metamaskProvider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: ETHEREUM_CHAIN_ID_HEX }],
    }),
    new Promise<void>(resolve => {
      const handler = (chainId: string) => {
        if (chainId === ETHEREUM_CHAIN_ID_HEX) {
          metamaskProvider.removeListener('chainChanged', handler);
          resolve();
        }
      };
      metamaskProvider.on('chainChanged', handler);
    }),
  ]);
};

/**
 * Reports whether the wallet is on the wrong chain and switches it; a no-op when EVM is disabled. The conditional hook
 * call is safe because `evmEnabled` never changes after mount.
 */
export function useEvmSwitchChain({ xChainId }: UseEvmSwitchChainOptions): UseEvmSwitchChainReturn {
  const evmEnabled = useIsChainEnabled('EVM');

  if (!evmEnabled) {
    return EVM_DISABLED_RESULT;
  }

  return useEvmSwitchChainInner({ xChainId });
}

function useEvmSwitchChainInner({ xChainId }: UseEvmSwitchChainOptions): UseEvmSwitchChainReturn {
  const xChainType = getXChainType(xChainId);
  const expectedChainId = baseChainInfo[xChainId].chainId;
  if (xChainType === 'EVM') {
    assert(typeof expectedChainId === 'number', '[useEvmSwitchChain] EVM chain must have numeric chainId');
  }

  const xService = useXService({ xChainType: 'INJECTIVE' });
  const injectiveXService = xService instanceof InjectiveXService ? xService : undefined;
  const ethereumChainId = useEthereumChainId();

  const { chainId } = useAccount();
  const isWrongChain = useMemo(() => {
    return (
      (xChainType === 'EVM' && chainId !== expectedChainId) ||
      (xChainType === 'INJECTIVE' &&
        injectiveXService !== undefined &&
        injectiveXService.walletStrategy.getWallet() === Wallet.Metamask &&
        ethereumChainId !== mainnet.id)
    );
  }, [xChainType, chainId, expectedChainId, ethereumChainId, injectiveXService]);

  const { switchChain } = useSwitchChain();

  const handleSwitchChain = useCallback(() => {
    if (xChainType === 'INJECTIVE') {
      void switchEthereumChain();
    } else if (xChainType === 'EVM' && typeof expectedChainId === 'number') {
      switchChain({ chainId: expectedChainId });
    }
  }, [switchChain, expectedChainId, xChainType]);

  return useMemo(
    () => ({
      isWrongChain,
      handleSwitchChain,
    }),
    [isWrongChain, handleSwitchChain],
  );
}
