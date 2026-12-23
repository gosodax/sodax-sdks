import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

/** The source files that end up in an app that imports `name` from this package. */
async function filesBundledFor(name: string): Promise<string[]> {
  const { metafile } = await build({
    stdin: {
      contents: `export { ${name} } from './index.js';`,
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    },
    bundle: true,
    format: 'esm',
    write: false,
    metafile: true,
  });
  return Object.values(metafile.outputs)
    .flatMap(({ inputs }) => Object.entries(inputs))
    .filter(([, { bytesInOutput }]) => bytesInOutput > 0)
    .map(([path]) => path.replace(/^.*\//, ''))
    .filter(file => file !== '<stdin>')
    .sort();
}

describe('tree shaking', () => {
  it.each([
    ['ChainKeys', ['chain-keys.ts']],
    ['baseChainInfo', ['chain-info.ts', 'chain-keys.ts']],
    ['isEvmChainKey', ['chain-info.ts', 'chain-keys.ts', 'utils.ts']],
    ['getChainType', ['chain-info.ts', 'chain-keys.ts', 'utils.ts']],
    ['detectBitcoinAddressType', ['bitcoin.ts']],
  ])('keeps the token tables out of an app that imports %s', async (name, files) => {
    expect(await filesBundledFor(name)).toEqual(files);
  });
});
