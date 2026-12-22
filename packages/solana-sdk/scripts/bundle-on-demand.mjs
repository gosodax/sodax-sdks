import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const bufferShim = fileURLToPath(new URL('./buffer-shim.js', import.meta.url));

// Inlines web3.js and Anchor into the files that load on demand, so published packages don't install either.
await build({
  entryPoints: ['src/on-demand/web3.ts', 'src/on-demand/anchor.ts'],
  outdir: 'dist/on-demand',
  allowOverwrite: true,
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2023',
  minifySyntax: true,
  // The browser builds also run on Node, which has fetch and WebSocket, once `window` and `global` resolve.
  define: { window: 'globalThis', global: 'globalThis', 'process.env.NODE_ENV': '"production"' },
  alias: { 'rpc-websockets': './src/on-demand/rpc-websockets.ts' },
  // Some dependencies read the global Buffer, which browsers don't have, and others `require` it, which ESM can't.
  inject: [bufferShim],
  plugins: [
    {
      name: 'buffer-shim',
      setup({ onResolve }) {
        onResolve({ filter: /^buffer\/?$/ }, ({ importer }) =>
          importer === bufferShim ? { path: 'buffer', external: true } : { path: bufferShim },
        );
      },
    },
  ],
  chunkNames: 'shared-[hash]',
  logLevel: 'warning',
});
