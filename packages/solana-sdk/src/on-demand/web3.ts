import { Transaction } from '@solana/web3.js';

export { Connection } from '@solana/web3.js';

const isLegacyTransaction = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && 'instructions' in value && !('header' in value);

// `simulateTransaction` tells a transaction from a message with `instanceof`, which misses the app's own web3.js class.
Object.defineProperty(Transaction, Symbol.hasInstance, { value: isLegacyTransaction });
