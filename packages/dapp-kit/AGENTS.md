# packages/dapp-kit

React Query hooks over `@sodax/sdk`, used beside `@sodax/wallet-sdk-react` without depending on it: consumers pass wallet objects in through hook params or mutation vars.

## Hooks

Copy the nearest hook in the same `src/hooks/<feature>/` directory; `swap/useSwap.ts` is a full mutation example. Export new hooks from the feature barrel. Lint, `_mutationContract.test.ts` and `_apiKeyWire.test.ts` check the mechanical shape. They cannot check these:

- Read hooks take one `{ params, queryOptions }` object. Mutation hooks take only `{ mutationOptions }`; every domain input arrives through `mutate(vars)`.
- Derive invalidation keys from `vars`, never from values closed over at hook time.
- Call the consumer's callback inside a hook-owned `onSuccess` or `onError`; do not replace it.
- Query keys are `[feature, action, ...identifiers]` in camelCase, with identifiers ordered chain, token, user, amount. Stringify `bigint` first.
- Invalidate the narrowest key that can have changed. Go broad only when the changed variant is unknown.
- Mark an invalidation with `void`: awaiting it delays the consumer's callback until the refetch finishes. Only the API approval hooks await, on purpose.
- A hook outside the wire-client directories that takes `apiConfig` needs an `_apiKeyWire.test.ts` row only if it calls the wire client itself. Otherwise the key travels through a service and is covered in `packages/sdk`.

`SodaxProvider` recreates the SDK when the `config` object's identity changes, so examples use a module constant or a memoized object. Preserve `meta.silent` when changing `createSodaxQueryClient`.

## Docs

When a hook's signature, keys, return shape or polling interval changes, search `packages/skills/skills/sodax-dapp-kit/` for its name, update the matches, and run `pnpm --filter @sodax/skills check:ai`. `README.md` is published to docs.sodax.com, so its in-repo links must be absolute GitHub URLs (`pnpm check:doc-links`).
