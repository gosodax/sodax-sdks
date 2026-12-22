import type { IXConnector } from '@/types/interfaces.js';

const SHORT_IDENTIFIER_THRESHOLD = 3;
const warnedShortIdentifiers = new Set<string>();

/**
 * Case-insensitive substring match on connector id and name, since a brand has different ids per chain (`hana-bitcoin`,
 * `io.hana.wallet`). To target one connector, find it by `id` instead.
 */
export function matchesConnectorIdentifier(connector: IXConnector, identifier: string): boolean {
  const needle = identifier.toLowerCase();

  if (needle.length > 0 && needle.length < SHORT_IDENTIFIER_THRESHOLD && !warnedShortIdentifiers.has(needle)) {
    warnedShortIdentifiers.add(needle);
    console.warn(
      `[matchesConnectorIdentifier] identifier "${identifier}" is ${needle.length} chars — substring matching on short strings frequently hits unintended connectors. Use a more distinctive wallet brand name, or match a single connector via useXConnectors(chainType).find(c => c.id === '...') directly.`,
    );
  }

  return connector.id.toLowerCase().includes(needle) || connector.name.toLowerCase().includes(needle);
}
