import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('../src/', import.meta.url));

const compile = (file: string): string =>
  ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
  }).outputText;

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
          onResolve({ filter: /^\./ }, ({ path: file, resolveDir }) => ({
            path: path.join(resolveDir, file.replace(/\.js$/, '.ts')),
            sideEffects: true,
          }));
          onResolve({ filter: /^[^.]/ }, ({ path: name }) => ({ path: name, external: true, sideEffects: false }));
          // Consumers bundle the compiled output, where a TypeScript enum is code no bundler drops.
          onLoad({ filter: /\.ts$/ }, ({ path: file }) => ({ contents: compile(file), loader: 'js' }));
        },
      },
    ],
  });
  const [output] = Object.values(result.metafile.outputs);
  return {
    code: result.outputFiles.map(({ text }) => text).join(''),
    files: Object.entries(output?.inputs ?? {})
      .filter(([file, { bytesInOutput }]) => file !== '<stdin>' && bytesInOutput > 0)
      .map(([file]) => path.basename(file))
      .sort(),
  };
}

describe('tree shaking', () => {
  it.each(['./index.js', './wallet.js'])('leaves nothing behind when nothing in %s is used', async entry => {
    const { code, files } = await bundle(`import '${entry}';`);
    expect(files).toEqual([]);
    expect(code.replace(/^(\/\/.*|import .*;)?$/gm, '').trim()).toBe('');
  });

  it.each([
    ['./index.js', 'toBase64', ['encoding.ts']],
    ['./index.js', 'getEthereumAddress', ['address.ts', 'encoding.ts']],
    ['./index.js', 'BaseAccount', ['Address.ts', 'BaseAccount.ts', 'address.ts', 'encoding.ts']],
    [
      './index.js',
      'ChainGrpcWasmApi',
      ['BaseGrpcConsumer.ts', 'ChainGrpcWasmApi.ts', 'encoding.ts', 'index.ts', 'query_pb.ts'],
    ],
    ['./wallet.js', 'Wallet', ['enums.ts']],
    ['./wallet.js', 'isEvmBrowserWallet', ['wallet.ts']],
  ])('from %s keeps only the code %s needs', async (entry, name, files) => {
    expect((await bundle(`export { ${name} } from '${entry}';`)).files).toEqual(files);
  });
});
