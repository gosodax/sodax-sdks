import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const compilerOptions = { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext };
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
          onResolve({ filter: /^\./ }, ({ path, resolveDir, kind }) => ({
            path: fileURLToPath(new URL(path.replace(/\.js$/, '.ts'), `file://${resolveDir}/`)),
            external: kind === 'dynamic-import',
            sideEffects: true,
          }));
          onResolve({ filter: /^[^.]/ }, ({ path }) => ({ path, external: true, sideEffects: false }));
          // SDKs bundle tsc's output, which can keep code that esbuild drops from TypeScript source, such as enums.
          onLoad({ filter: /\.ts$/ }, async ({ path }) => ({
            contents: ts.transpileModule(await readFile(path, 'utf8'), { compilerOptions }).outputText,
          }));
        },
      },
    ],
  });
  const [output] = Object.values(result.metafile.outputs);
  return {
    code: result.outputFiles.map(({ text }) => text).join(''),
    files: Object.entries(output?.inputs ?? {})
      .filter(([path, { bytesInOutput }]) => bytesInOutput > 0 && path !== '<stdin>')
      .map(([path]) => path.replace(/^.*src\//, ''))
      .sort(),
  };
}

const PUBLIC_KEY = ['core/bytes.ts', 'core/key-number.ts', 'core/public-key.ts'];

describe('tree shaking', () => {
  it.each(['index', 'wallet', 'react'])('leaves nothing behind when nothing from ./%s is used', async entry => {
    const { code, files } = await bundle(`import './${entry}.js';`);
    expect(files).toEqual([]);
    expect(code.trim()).toBe('');
  });

  it.each([
    ['TransactionInstruction', ['core/instruction.ts']],
    ['unpackTokenAmount', ['token.ts']],
    ['PublicKey', PUBLIC_KEY],
    ['getAssociatedTokenAddress', [...PUBLIC_KEY, 'token.ts']],
    ['createTransaction', [...PUBLIC_KEY, 'core/ed25519.ts', 'core/message.ts', 'core/transaction.ts'].sort()],
  ])('keeps only the code %s needs', async (name, files) => {
    expect((await bundle(`export { ${name} } from './index.js';`)).files).toEqual(files);
  });

  it('keeps signing code out of an RPC connection', async () => {
    const { files } = await bundle(`export { createConnection } from './index.js';`);
    expect(files).toContain('rpc/connection.ts');
    expect(files).not.toContain('core/ed25519.ts');
    expect(files).not.toContain('core/transaction.ts');
  });
});
