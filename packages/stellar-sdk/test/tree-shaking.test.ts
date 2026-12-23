import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { annotatePure } from '../scripts/annotate-pure.mjs';

const src = fileURLToPath(new URL('../src/', import.meta.url));

const compiled = new Map<string, string>();

/** Compiles a source file the way `pnpm build` does. */
function compile(path: string): string {
  const cached = compiled.get(path);
  if (cached !== undefined) return cached;
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext },
  });
  const code = annotatePure(outputText);
  compiled.set(path, code);
  return code;
}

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
          onResolve({ filter: /^\./ }, ({ path, importer }) => ({
            path: resolve(importer === '<stdin>' ? src : dirname(importer), path.replace(/\.js$/, '.ts')),
            sideEffects: true,
          }));
          onResolve({ filter: /^[^.]/ }, ({ path }) => ({ path, external: true, sideEffects: false }));
          onLoad({ filter: /\.ts$/ }, ({ path }) => ({ contents: compile(path), loader: 'js' }));
        },
      },
    ],
  });
  const [output] = Object.values(result.metafile.outputs);
  return {
    code: result.outputFiles.map(({ text }) => text).join(''),
    files: Object.entries(output?.inputs ?? {})
      .filter(([path, { bytesInOutput }]) => bytesInOutput > 0 && path !== '<stdin>')
      .map(([path]) => path.replace(/^.*\//, ''))
      .sort(),
  };
}

describe('tree shaking', { timeout: 30_000 }, () => {
  it.each([
    'index',
    'horizon',
    'rpc',
    'wallet',
    'xdr',
  ])('leaves nothing behind when nothing in %s is used', async entry => {
    const { code, files } = await bundle(`import './${entry}.js';`);
    expect(files).toEqual([]);
    expect(code.replace(/^(\/\/.*|import .*;)?$/gm, '').trim()).toBe('');
  });

  it.each([
    ['index', 'Networks', ['network.ts']],
    ['index', 'verify', ['ed25519.ts', 'signing.ts']],
    ['index', 'StrKey', ['checksum.ts', 'strkey.ts']],
    ['rpc', 'Api', ['api.ts']],
    ['horizon', 'HorizonApi', ['horizon_api.ts']],
  ])('keeps only the code %s needs for %s', async (entry, name, files) => {
    expect((await bundle(`export { ${name} } from './${entry}.js';`)).files).toEqual(files);
  });

  it('bundles the operation result types only with the server that parses them', async () => {
    const files = async (name: string) => (await bundle(`export { ${name} } from './rpc.js';`)).files;
    expect(await files('BaseServer')).not.toContain('operation-result-tr.ts');
    expect(await files('Server')).toContain('operation-result-tr.ts');
  });
});

describe('annotatePure', () => {
  it('keeps the value of every kind of load-time initializer', () => {
    const code = annotatePure(
      [
        'const log = [];',
        'const base = [1, 2].map(n => n * 2);',
        'class Shape { static self = this.name; static sizes = new Set(base); static plain = 1; }',
        'var Color;',
        '(function (Color) {',
        '    Color["RED"] = "red"; // trailing comment',
        '})(Color || (Color = {}));',
        'return { base, self: Shape.self, sizes: [...Shape.sizes], plain: Shape.plain, Color };',
      ].join('\n'),
    );
    expect(new Function(code)()).toEqual({
      base: [2, 4],
      self: 'Shape',
      sizes: [2, 4],
      plain: 1,
      Color: { RED: 'red' },
    });
  });
});
