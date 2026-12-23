import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const COMPILER_OPTIONS = { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext };
const src = fileURLToPath(new URL('../src/', import.meta.url));

/** Bundles `code` as an app would after SODAX ships this package inside one file, where `sideEffects` has no say. */
async function bundle(code: string): Promise<{ code: string; files: string[] }> {
  const result = await build({
    stdin: { contents: code, resolveDir: src },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false,
    metafile: true,
    plugins: [
      {
        name: 'one-file',
        setup({ onResolve, onLoad }) {
          // Consumers bundle the output of tsc, which keeps code esbuild would drop from the source, such as an enum.
          onLoad({ filter: /\.ts$/ }, ({ path }) => ({
            contents: ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: COMPILER_OPTIONS }).outputText,
          }));
          onResolve({ filter: /^\./ }, ({ path, resolveDir }) => ({
            path: join(resolveDir, path.replace(/\.js$/, '.ts')),
            sideEffects: true,
          }));
          onResolve({ filter: /^[^.]/ }, ({ path }) => ({ path, external: true, sideEffects: false }));
        },
      },
    ],
  });
  const [output] = Object.values(result.metafile.outputs);
  const kept = Object.entries(output?.inputs ?? {}).filter(([, { bytesInOutput }]) => bytesInOutput > 0);
  return {
    code: result.outputFiles.map(({ text }) => text).join(''),
    files: kept
      .map(([path]) => path.replace(/^.*\bsrc\//, ''))
      .filter(path => path !== '<stdin>')
      .sort(),
  };
}

describe('tree shaking', () => {
  it('leaves nothing behind when nothing is used', async () => {
    const { code, files } = await bundle(`import './index.js'; import './wallet.js';`);
    expect(files).toEqual([]);
    expect(code.replace(/^(\/\/.*|import .*;)?$/gm, '').trim()).toBe('');
  });

  it.each([
    ['Address', './index.js', ['address/Address.ts', 'utils/crc16.ts', 'utils/subBuffer.ts']],
    ['SendMode', './wallet.js', ['types/Message.ts']],
    ['sign', './wallet.js', ['crypto/ed25519.ts']],
    ['TonClient', './wallet.js', ['client/TonClient.ts']],
  ])('keeps only the code %s needs', async (name, entry, files) => {
    expect((await bundle(`export { ${name} } from '${entry}';`)).files).toEqual(files);
  });

  it('keeps wallet code out of the entry the core SDK uses', async () => {
    const { files } = await bundle(`export * from './index.js';`);
    expect(files.filter(file => /^(client|crypto|wallet)\/|Message/.test(file))).toEqual([]);
  });
});
