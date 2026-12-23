import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('../src/', import.meta.url));

/** Bundles `code` as an app would after `@sodax/sdk` ships this package in one file, where `sideEffects` has no say. */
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
          onResolve({ filter: /^\./ }, ({ path, resolveDir }) => ({
            path: fileURLToPath(new URL(path.replace(/\.js$/, '.ts'), `file://${resolveDir}/`)),
            sideEffects: true,
          }));
          onResolve({ filter: /^[^./]/ }, ({ path }) => ({ path, external: true, sideEffects: false }));
          // tsc output is what ships; esbuild compiles TypeScript itself in a form that is easier to drop.
          onLoad({ filter: /\.ts$/ }, async ({ path }) => ({
            contents: ts.transpileModule(await readFile(path, 'utf8'), {
              compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
            }).outputText,
            loader: 'js',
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
      .map(([path]) => path.replace(/^.*\/src\//, '').replace(/^src\//, ''))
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
    ['CLPoolManagerAbi', ['infinity/abis.ts']],
    ['Token', ['core/invariant.ts', 'core/token.ts']],
    ['maxLiquidityForAmounts', ['v3/constants.ts', 'v3/maxLiquidityForAmounts.ts']],
    ['getSqrtRatioAtTick', ['core/constants.ts', 'core/invariant.ts', 'v3/tickMath.ts']],
  ])('keeps only the code %s needs', async (name, files) => {
    expect((await bundle(`export { ${name} } from './index.js';`)).files).toEqual(files);
  });

  it('keeps only the actions an encoder sends', async () => {
    const { code } = await bundle(`export { encodeCLPositionManagerDecreaseLiquidityCalldata } from './index.js';`);
    expect(code).toContain('var CL_DECREASE_LIQUIDITY =');
    expect(code).not.toMatch(/CL_MINT_POSITION|CL_INCREASE_LIQUIDITY|CLPositionManagerAbi|parseAbiParameters/);
  });
});
