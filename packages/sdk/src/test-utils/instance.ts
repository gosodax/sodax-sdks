import { Sodax, type SodaxOptions } from '../Sodax.js';
import type { ChainEntries } from '../shared/chain/ChainEntry.js';
import type { FeatureEntries } from '../shared/entities/FeatureEntry.js';
import { untyped } from './recordChainQuestions.js';

/** What an instance is made of, when a test builds it from a list the compiler cannot see. */
export type Entries = { readonly chains: Partial<ChainEntries>; readonly features: Partial<FeatureEntries> };

/** An instance as an untyped caller holds it: everything typed as present, whatever was listed. */
export const untypedInstance = (options: SodaxOptions<Partial<ChainEntries>, Partial<FeatureEntries>>): Sodax =>
  untyped(new Sodax(options));
