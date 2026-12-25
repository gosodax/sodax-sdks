import { defineConfig } from 'tsup';

export default defineConfig(() => ({
  entry: ['src/index.ts'],
  format: ['esm'],
  outDir: 'dist',
  splitting: false,
  sourcemap: !process.env.CI, // Off in CI, which publishes.
  dts: true,
  clean: true,
  target: 'es2023',
  treeshake: true,
  platform: 'neutral', // Works in both node and browser.
  outExtension: () => ({ js: '.mjs' }),
}));
