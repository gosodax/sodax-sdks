/**
 * TODO(#1070): bundled to work around a Turbopack scope-hoisting cycle that crashes Next.js 16 client builds. Remove
 * this subpath once upstream fixes it.
 */

export { request, disconnect } from '@stacks/connect';
export type { StacksProvider } from '@stacks/connect';
