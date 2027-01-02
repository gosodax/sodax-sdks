# apps/node-cjs

Checks that a CommonJS TypeScript app can compile against and `require()` the ES module packages. `pnpm test` is the check; a throw is a regression.

- Keep the app CommonJS: no `"type": "module"`.
- TypeScript stays at 5.8, the oldest version the migration guide promises.
- Test a new case by adding a `require` or import to `src/index.ts`.
- The private key in `src/index.ts` is a mock. Never put a real one there.
