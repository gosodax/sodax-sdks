import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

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
        setup({ onLoad, onResolve }) {
          onResolve({ filter: /^\./ }, ({ path }) => ({ path: `${src}${path.slice(2, -3)}.ts`, sideEffects: true }));
          onResolve({ filter: /^[^.]/ }, ({ path }) => ({ path, external: true, sideEffects: false }));
          // Consumers bundle the tsc output, where an enum is a call; esbuild would drop it from the source.
          onLoad({ filter: /\.ts$/ }, async ({ path }) => ({
            contents: ts.transpileModule(await readFile(path, 'utf8'), {
              compilerOptions: {
                target: ts.ScriptTarget.ES2023,
                module: ts.ModuleKind.ESNext,
                verbatimModuleSyntax: true,
              },
            }).outputText,
          }));
        },
      },
    ],
  });
  const [output] = Object.values(result.metafile.outputs);
  const kept = Object.entries(output?.inputs ?? {}).filter(([, { bytesInOutput }]) => bytesInOutput > 0);
  return {
    code: result.outputFiles.map(({ text }) => text).join(''),
    files: kept
      .map(([path]) => path.replace(/^.*\//, ''))
      .filter(path => path !== '<stdin>')
      .sort(),
  };
}

describe('tree shaking', () => {
  it('leaves nothing behind when nothing is used', async () => {
    const { code, files } = await bundle(`import './index.js';`);
    expect(files).toEqual([]);
    expect(code.replace(/^(\/\/.*|import .*;)?$/gm, '').trim()).toBe('');
  });

  it.each([
    ['decodeBech32Address', ['address.ts']],
    ['derivePublicKey', ['ecc.ts']],
    ['networks', ['ecc.ts', 'networks.ts']],
    ['p2wpkh', ['address.ts', 'hash.ts', 'payments.ts']],
  ])('keeps only the code %s needs', async (name, files) => {
    expect((await bundle(`export { ${name} } from './index.js';`)).files).toEqual(files);
  });

  it('sets up the curve library of bitcoinjs-lib when the networks are used', async () => {
    expect((await bundle(`export { networks } from './index.js';`)).code).toMatch(/^ {2}initEccLib\(ecc,/m);
  });
});
