import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const fromHere = (path: string) => realpathSync(fileURLToPath(new URL(path, import.meta.url)));

export default defineConfig({
  plugins: [
    {
      // Gives src/on-demand the web3.js build and the WebSocket client that scripts/bundle-on-demand.mjs bundles.
      name: 'on-demand-bundle',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === 'rpc-websockets') return fromHere('./src/on-demand/rpc-websockets.ts');
        if (source !== '@solana/web3.js' || !importer?.includes('/src/on-demand/')) return undefined;
        return fromHere('./node_modules/@solana/web3.js/lib/index.browser.esm.js');
      },
    },
  ],
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    testTimeout: 30_000, // the first test to load web3.js also transforms it, which takes over 5s on a busy CI runner
    server: { deps: { inline: [/@solana\/web3\.js/] } },
  },
});
