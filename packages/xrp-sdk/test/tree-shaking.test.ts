import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('../src/', import.meta.url));

/** Compiles as `tsc` does: esbuild drops an unused enum from TypeScript, but not from the JavaScript we ship. */
const compile = (code: string): string =>
  ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } })
    .outputText;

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
          onLoad({ filter: /\.ts$/ }, async ({ path }) => ({ contents: compile(await readFile(path, 'utf8')) }));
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
    ['hexToBytes', ['bytes.ts']],
    ['decodeSeed', ['address.ts', 'bytes.ts']],
  ])('keeps only the code %s needs', async (name, files) => {
    expect((await bundle(`export { ${name} } from './index.js';`)).files).toEqual(files);
  });
});
