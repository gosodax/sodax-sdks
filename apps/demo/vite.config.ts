import path from 'node:path';
import react from '@vitejs/plugin-react';
import type { ConfigEnv } from 'vite';
import { defineConfig, loadEnv } from 'vite';
import { nodePolyfills } from '@bangjelkoski/vite-plugin-node-polyfills';
import tailwindcss from '@tailwindcss/vite';
import svgr from 'vite-plugin-svgr';
import viteTsconfigPaths from 'vite-tsconfig-paths';
import { BROWSER_ENV_KEYS } from './scripts/browser-env.mjs';

export default defineConfig(({ command, mode }: ConfigEnv) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Koios answers CORS preflights but sends no Access-Control-Allow-Origin on the GET/POST itself, so a browser cannot
  // read it directly. Cardano reads go same-origin through `/__koios` (see `CARDANO_RPC_URL` in `src/providers.tsx`).
  const koios = new URL(env.CARDANO_KOIOS_URL || 'https://api.koios.rest/api/v1');

  return {
    // depending on your application, base can also be "/"
    base: '/',
    plugins: [
      tailwindcss(),
      svgr({
        include: '**/*.svg',
        svgrOptions: {
          ref: true,
        },
      }),
      viteTsconfigPaths(),
      react({
        babel: {
          plugins: ['macros'],
        },
      }),
      nodePolyfills({ protocolImports: true }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        buffer: 'buffer/',
      },
      // The SDK's `./privy` entry and this app must share one Privy copy, or the workspace's second copy
      // splits Privy's React context (and pulls in peers this app does not use).
      dedupe: ['@privy-io/react-auth'],
    },

    optimizeDeps: {
      include: ['buffer'],
    },
    server: {
      // this ensures that the browser opens upon server start
      open: true,
      // this sets a default port to 3000
      port: 3000,
      // Local observability testing (no DNS): forward `/__intake/*` to the localhost mock-intake
      // server (`pnpm mock-intake`). The browser only ever talks to this same-origin path, so the
      // Sentry/Datadog adapters need no DNS resolution and trigger no CORS preflight.
      proxy: {
        '/__intake': {
          target: env.MOCK_INTAKE_URL || 'http://localhost:9009',
          changeOrigin: true,
          rewrite: p => p.replace(/^\/__intake/, ''),
        },
        '/__koios': {
          target: koios.origin,
          changeOrigin: true,
          rewrite: p => koios.pathname.replace(/\/$/, '') + p.replace(/^\/__koios/, ''),
        },
      },
    },
    define: {
      global: 'globalThis',
      // `env` holds the whole shell environment (empty prefix), so never inline it unfiltered.
      'process.env': Object.fromEntries(BROWSER_ENV_KEYS.filter(key => key in env).map(key => [key, env[key]])),
      'process.version': JSON.stringify(''),
    },
  };
});
