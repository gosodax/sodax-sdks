import { HUB_CHAIN_KEY, type SpokeChainKey, spokeChainConfig } from '@sodax/types';

type Kind = 'chains' | 'features';

const MARKER_PREFIX: Record<Kind, string> = { chains: 'sodax:chain:', features: 'sodax:feature:' };
const MOVED_TO_ENTRY = ['swaps', 'moneyMarket', 'bridge', 'leverageYield', 'dex'];
const REMOVED: Record<string, string> = { swapsOptions: 'swaps', bridgeOptions: 'bridge' };
const EVERYTHING =
  "To list everything: import { chains, features } from '@sodax/sdk/all' and write new Sodax({ chains, features }).";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isChainKey = (key: string): key is SpokeChainKey => Object.hasOwn(spokeChainConfig, key);

/** The line that lists a chain type or a feature: what to import, and the option to pass it in. */
export const howToList = (kind: Kind, name: string): string =>
  `import { ${name} } from '@sodax/sdk/${kind}/${name}' and pass it in \`${kind}\` of new Sodax({ chains, features }).`;

/** Where the v2 settings of one chain go now. */
function whereChainSettingsGo(chainKey: SpokeChainKey): string {
  if (chainKey === HUB_CHAIN_KEY) return 'The settings of the hub are the `hub` option: hub: { ... }';
  const chainType = spokeChainConfig[chainKey].chain.type.toLowerCase();
  return `Settings now sit on the entry of the chain type: chains: { ${chainType}: ${chainType}.with({ "${chainKey}": { ... } }) }`;
}

function assertEntries(kind: Kind, record: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    if (isRecord(value) && value.marker === `${MARKER_PREFIX[kind]}${key}`) continue;
    if (kind === 'chains' && isChainKey(key)) {
      throw new Error(`chains["${key}"] holds the settings of a chain, as in v2. ${whereChainSettingsGo(key)}.`);
    }
    throw new Error(`${kind}.${key} is not the entry \`${key}\`. If "${key}" is right, ${howToList(kind, key)}`);
  }
}

/** The record without the keys set to `undefined`: such a key lists nothing, as its type says. */
export function withoutUnset<T extends object>(record: T): T {
  const listed = { ...record };
  for (const key of Object.keys(listed)) {
    if (Reflect.get(listed, key) === undefined) Reflect.deleteProperty(listed, key);
  }
  return listed;
}

/** Refuses options that do not say what the instance is made of, each with the line to write instead. */
export function assertListing(options: unknown): void {
  if (!isRecord(options) || !isRecord(options.chains) || !isRecord(options.features)) {
    throw new Error(`new Sodax() takes \`chains\` and \`features\`. ${EVERYTHING}`);
  }
  for (const key of MOVED_TO_ENTRY) {
    if (key in options) {
      throw new Error(
        `The option \`${key}\` moved onto its entry. Write features: { ${key}: ${key}.with({ ... }) } with the same value.`,
      );
    }
  }
  for (const [key, feature] of Object.entries(REMOVED)) {
    if (key in options) {
      throw new Error(
        `The option \`${key}\` was removed. Write features: { ${feature}: ${feature}.with({ useBackendSubmitTx }) }.`,
      );
    }
  }
  assertEntries('chains', options.chains);
  assertEntries('features', options.features);
}
