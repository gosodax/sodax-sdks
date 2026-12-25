import { builtinModules } from 'node:module';
import { defineConfig, type Rolldown } from 'tsdown';
import { sharedOptions } from '../../tsdown.base.mts';

const BUNDLED = ['@stacks/transactions', '@stacks/network', '@stacks/connect'];
const STUBBED = /^(@reown\/appkit|@reown\/appkit-universal-connector|@stacks\/connect-ui|cross-fetch)(?:$|\/)/;
const STUB_PREFIX = '\0stub:';

// @stacks/connect imports these names; `verify-stacks-connect-ui-stub.mjs` fails the build when the list drifts.
const CONNECT_UI_STUB = `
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
`;

/**
 * Stubs unused `@stacks/connect` dependencies that break Turbopack SSR (#1070). SODAX calls browser wallets directly,
 * so it needs neither WalletConnect (`@reown/appkit`) nor the connect-ui picker.
 */
const stubUnusedPackages: Rolldown.Plugin = {
  name: 'stub-unused-packages',
  resolveId: {
    order: 'pre',
    handler(id) {
      const name = STUBBED.exec(id)?.[1];
      return name && STUB_PREFIX + name;
    },
  },
  load(id) {
    if (!id.startsWith(STUB_PREFIX)) return;
    return id === `${STUB_PREFIX}@stacks/connect-ui` ? CONNECT_UI_STUB : 'export {}';
  },
};

export default defineConfig({
  ...sharedOptions,
  // Entry points share chunks, so apps get one instance of @stacks/transactions.
  entry: {
    'stacks/core/index': 'src/stacks/core/index.ts',
    'stacks/connect/index': 'src/stacks/connect/index.ts',
  },
  platform: 'browser',
  sourcemap: false,
  deps: {
    // TODO(#1070): drop each entry once its upstream Turbopack issue is fixed.
    alwaysBundle: BUNDLED,
    dts: { neverBundle: BUNDLED },
    // Bundled dependencies reach Node builtins transitively.
    neverBundle: [...builtinModules, /^node:/, 'node-fetch'],
  },
  // Picks the XHR adapter of packages with a "browser" field; the Node one crashes Turbopack client builds.
  inputOptions: { resolve: { mainFields: ['browser', 'module', 'main'], conditionNames: ['browser', 'import'] } },
  plugins: [stubUnusedPackages],
});
