const DYNAMIC_IMPORT = /\bimport\((["'][^"']+["'])\)/g;

/**
 * tsup plugin: loads on-demand code with `require` in CommonJS builds. Jest rejects a native `import()` there.
 *
 * @returns {NonNullable<import('tsup').Options['plugins']>[number]}
 */
export function requireInCjs() {
  return {
    name: 'require-in-cjs',
    renderChunk(code, { map }) {
      if (this.format !== 'cjs') return undefined;
      return { code: code.replace(DYNAMIC_IMPORT, 'Promise.resolve().then(() => require($1))'), map };
    },
  };
}
