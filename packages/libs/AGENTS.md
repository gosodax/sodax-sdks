# packages/libs

Internal, not public API. Bundles third-party libraries that need a non-trivial build workaround and re-exports them through stable subpaths, so `sdk`, `wallet-sdk-core` and `wallet-sdk-react` do not each repeat the workaround. [`README.md`](README.md) says when a dependency belongs here and how to add or remove a subpath; [`tsup.config.ts`](tsup.config.ts) explains each workaround.

- Do not add a dependency that works when consumers import it directly. Re-export only the names consumers use.
- Every barrel keeps a doc comment with the upstream root cause and the condition for reverting it.
- A workaround that assumes the shape of an upstream package needs a build-time drift check in `scripts/`; it would otherwise break silently on upgrade.
- Newly bundled dependency: add its markers to `FORBIDDEN_INLINE_MARKERS` in `scripts/verify-no-duplicate-bundling.mjs`. Use function declarations or internal strings, not RPC method names, which consumer call sites also contain.
- `verify-stacks-connect-ui-stub.mjs` failing after a `@stacks/connect` upgrade: add the new name to both the stub in `tsup.config.ts` and `STUB_EXPORTS` in the script.
- Consumer tests mock the subpath (`vi.mock('@sodax/libs/stacks/core', …)`), not the upstream package. `packages/sdk/src/shared/services/spoke/StacksSpokeService.test.ts` shows how to keep the real exports.
