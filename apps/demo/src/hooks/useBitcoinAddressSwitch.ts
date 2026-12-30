import type { BtcWalletAddressType } from '@sodax/dapp-kit';
import { useXConnect, useXConnection, useXConnectors, useXDisconnect } from '@sodax/wallet-sdk-react';
import { BitcoinHanaXConnector, XverseXConnector } from '@sodax/wallet-sdk-react/xchains/bitcoin';
import { useState } from 'react';

/** Switches Xverse or Hana between its Taproot and Native SegWit address, by connecting again. */
export function useBitcoinAddressSwitch() {
  const connection = useXConnection({ xChainType: 'BITCOIN' });
  const connectors = useXConnectors({ xChainType: 'BITCOIN' });
  const { mutateAsync: connect } = useXConnect();
  const disconnect = useXDisconnect();
  const [isSwitching, setIsSwitching] = useState(false);

  const active = connectors.find(({ id }) => id === connection?.xConnectorId);
  const connector = active instanceof XverseXConnector || active instanceof BitcoinHanaXConnector ? active : undefined;

  const switchTo = async (type: BtcWalletAddressType): Promise<void> => {
    if (!connector) return;
    setIsSwitching(true);
    try {
      connector.setAddressPurpose(type);
      disconnect({ xChainType: 'BITCOIN' });
      await connect(connector);
    } catch (e) {
      console.error('Failed to switch address type', e);
    } finally {
      setIsSwitching(false);
    }
  };

  return { canSwitch: !!connector, isSwitching, switchTo };
}
