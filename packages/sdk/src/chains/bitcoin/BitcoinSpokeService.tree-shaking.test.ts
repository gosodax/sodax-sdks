import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';

it('leaves no Bitcoin code in an app that does not use it', async () => {
  const { metafile } = await build({
    stdin: { contents: `import './BitcoinSpokeService.js';`, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false,
    metafile: true,
    plugins: [
      {
        name: 'one-file',
        setup({ onResolve, resolve }) {
          onResolve({ filter: /^(\.|@sodax\/bitcoin-sdk$)/ }, async ({ path, pluginData, ...options }) => {
            if (pluginData === 'resolved') return undefined;
            return { ...(await resolve(path, { ...options, pluginData: 'resolved' })), sideEffects: true };
          });
          onResolve({ filter: /^[^.]/ }, ({ path }) =>
            path === '@sodax/bitcoin-sdk' ? undefined : { path, external: true, sideEffects: false },
          );
        },
      },
    ],
  });
  const [output] = Object.values(metafile.outputs);
  const loaded = Object.keys(metafile.inputs).filter(path => /bitcoin|btc/i.test(path));
  expect(loaded).toContainEqual(expect.stringMatching(/bitcoin-sdk\/dist\/networks\.js$/));
  expect(loaded.filter(path => output?.inputs[path]?.bytesInOutput)).toEqual([]);
});
