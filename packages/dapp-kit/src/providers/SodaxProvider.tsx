import { useMemo, type ReactNode, type ReactElement } from 'react';
import { Sodax, type ChainEntries, type FeatureEntries, type SodaxOptions } from '@sodax/sdk';
import { SodaxContext } from '@/contexts/index.js';

interface SodaxProviderProps<C extends Partial<ChainEntries>, F extends Partial<FeatureEntries>> {
  children: ReactNode;
  /** Tracked by reference: a new identity re-creates the SDK and resets consumers, so memoize it. */
  config: SodaxOptions<C, F>;
}

/** Hooks are typed for the instance that lists everything. Reading a feature that is not listed throws the SDK's error. */
const isForHooks = (sodax: object): sodax is Sodax => sodax instanceof Sodax;

/** Root provider for `@sodax/dapp-kit`. Must be paired with `QueryClientProvider`. */
export const SodaxProvider = <C extends Partial<ChainEntries>, F extends Partial<FeatureEntries>>({
  children,
  config,
}: SodaxProviderProps<C, F>): ReactElement => {
  const contextValue = useMemo(() => {
    const sodax = new Sodax(config);
    return isForHooks(sodax) ? { sodax } : null;
  }, [config]);

  return <SodaxContext.Provider value={contextValue}>{children}</SodaxContext.Provider>;
};
