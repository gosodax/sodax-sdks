// One build per bundler setup. Each takes the app's file and a work folder, builds for a browser with the
// bundler's production defaults, and returns the folder that holds `index.html` and the scripts it loads.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EMPTY = path.join(HERE, 'empty.js');

/** Writes the page in `dir` that loads the script `src` beside it. */
function page(dir, src, { module }) {
  const type = module ? ' type="module"' : '';
  const html = `<!doctype html><html><body><script${type} src="./${src}"></script></body></html>\n`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), html);
}

const esbuild =
  splitting =>
  async ({ file, work }) => {
    const { build } = await import('esbuild');
    const out = path.join(work, 'out');
    await build({
      entryPoints: { app: file },
      bundle: true,
      format: 'esm',
      platform: 'browser',
      minify: true,
      splitting,
      outdir: out,
      alias: { crypto: EMPTY },
      logLevel: 'error',
    });
    page(out, 'app.js', { module: true });
    return out;
  };

async function vite({ file, work }) {
  const { build } = await import('vite');
  const out = path.join(work, 'out');
  page(work, 'main.js', { module: true });
  writeFileSync(path.join(work, 'main.js'), `import ${JSON.stringify(file)};\n`);
  await build({ root: work, configFile: false, logLevel: 'error', base: './', build: { outDir: out } });
  return out;
}

/** webpack and Rspack take the same configuration. */
const webpackLike =
  load =>
  async ({ file, work }) => {
    const compile = await load();
    const out = path.join(work, 'out');
    const stats = await new Promise((resolve, reject) => {
      compile(
        {
          mode: 'production',
          context: work,
          entry: { app: file },
          output: { path: out, filename: '[name].js' },
          resolve: { fallback: { crypto: false } },
          performance: { hints: false },
        },
        (error, result) => (error ? reject(error) : resolve(result)),
      );
    });
    if (stats.hasErrors()) throw new Error(stats.toString('errors-only'));
    page(out, 'app.js', { module: false });
    return out;
  };

async function next({ file, work }) {
  const app = path.join(work, 'app');
  mkdirSync(app, { recursive: true });
  writeFileSync(
    path.join(work, 'next.config.mjs'),
    `export default { output: 'export', turbopack: { root: ${JSON.stringify(HERE)} } };\n`,
  );
  writeFileSync(
    path.join(app, 'layout.js'),
    'export default function Layout({ children }) {\n  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n}\n',
  );
  writeFileSync(
    path.join(app, 'page.js'),
    `'use client';\nimport ${JSON.stringify(path.relative(app, file))};\n\nexport default function Page() {\n  return null;\n}\n`,
  );
  const cli = createRequire(import.meta.url).resolve('next/dist/bin/next');
  execFileSync(process.execPath, [cli, 'build'], {
    cwd: work,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  return path.join(work, 'out');
}

/** `splits` says whether the setup puts an `import()` of the app in a file of its own. */
export const BUNDLERS = {
  vite: { build: vite, splits: true },
  webpack: { build: webpackLike(async () => (await import('webpack')).default), splits: true },
  rspack: { build: webpackLike(async () => (await import('@rspack/core')).rspack), splits: true },
  next: { build: next, splits: true },
  'esbuild, split': { build: esbuild(true), splits: true },
  'esbuild, one file': { build: esbuild(false), splits: false },
};
