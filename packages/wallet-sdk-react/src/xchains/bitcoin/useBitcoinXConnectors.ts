import { useMemo } from 'react';
import { BitcoinXConnector } from './BitcoinXConnector.js';
import { useXService } from '@/hooks/useXService.js';

export function useBitcoinXConnectors(): BitcoinXConnector[] {
  const xService = useXService({ xChainType: 'BITCOIN' });

  return useMemo(() => {
    const connectors = xService?.getXConnectors() ?? [];
    return connectors.filter((c): c is BitcoinXConnector => c instanceof BitcoinXConnector);
  }, [xService]);
}
