import { builtinModules } from 'node:module';
import { defineConfig, type Options } from 'tsup';

type EsbuildPlugin = NonNullable<Options['esbuildPlugins']>[number];

/**
 * Stubs unused `@stacks/connect` dependencies that break Turbopack SSR (#1070). SODAX calls browser wallets directly,
 * so it needs neither WalletConnect (`@reown/appkit`) nor the connect-ui picker.
 */
const stubUnusedPackages: EsbuildPlugin = {
  name: 'stub-unused-packages',
  setup(build) {
    const stubbed = ['@reown/appkit', '@reown/appkit-universal-connector', '@stacks/connect-ui', 'cross-fetch'];
    for (const pkg of stubbed) {
      // Anchor the tail so `wallet-ledger` doesn't also catch a future `wallet-ledger-legacy`.
      const escaped = pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      build.onResolve({ filter: new RegExp(`^${escaped}(?:$|/)`) }, () => ({
        path: pkg,
        namespace: 'stub',
      }));
    }
    build.onLoad({ filter: /.*/, namespace: 'stub' }, args => {
      // @stacks/connect imports these names; `verify-stacks-connect-ui-stub.mjs` fails the build when the list drifts.
      if (args.path === '@stacks/connect-ui') {
        return {
          contents: `
            const noop = () => {};
            const noopArr = () => [];
            const noopUndef = () => undefined;
            export const getInstalledProviders = noopArr;
            export const getProviderFromId = noopUndef;
            export const getSelectedProviderId = noopUndef;
            export const getProvider = noopUndef;
            export const clearSelectedProviderId = noop;
            export const setSelectedProviderId = noop;
            export const defineCustomElements = noop;
            export const isProviderSelected = () => false;
          `,
          loader: 'js',
        };
      }
      return { contents: 'export {}', loader: 'js' };
    });
  },
};

export default defineConfig(options => ({
  entry: {
    'stacks/core/index': 'src/stacks/core/index.ts',
    'stacks/connect/index': 'src/stacks/connect/index.ts',
  },
  format: ['esm', 'cjs'],
  outDir: 'dist',
  // Without splitting, each ESM subpath inlines its own @stacks/transactions, giving consumers two module instances.
  // esbuild cannot split CJS.
  splitting: true,
  // esbuild emits null `sourcesContent` for some inlined files, which makes downstream vitest runs warn.
  sourcemap: false,
  dts: true,
  clean: true,
  target: 'es2023',
  treeshake: true,
  external: [
    // `platform: 'browser'` does not externalize Node builtins, which bundled dependencies reach transitively.
    ...builtinModules,
    ...builtinModules.map(m => `node:${m}`),
    'node-fetch',
  ],
  // TODO(#1070): drop each entry once its upstream Turbopack issue is fixed.
  noExternal: ['@stacks/transactions', '@stacks/network', '@stacks/connect'],
  esbuildPlugins: [stubUnusedPackages],
  esbuildOptions(options) {
    // Picks the XHR adapter of packages with a "browser" field; the Node one crashes Turbopack client builds.
    options.platform = 'browser';
    options.mainFields = ['browser', 'module', 'main'];
    options.conditions = ['browser', 'import'];
    // MIT requires shipping the license headers of inlined @stacks/* source; this writes them to `*.LEGAL.txt`.
    options.legalComments = 'external';
  },
  outExtension({ format }) {
    return {
      js: format === 'esm' ? '.mjs' : '.cjs',
    };
  },
}));
