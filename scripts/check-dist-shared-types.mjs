import { readFileSync } from 'node:fs';
import { listScripts } from './check-dist-node-globals.mjs';

// Post-build gate: ES module output must import `@sodax/types`, or an app with several SODAX packages ships its tables
// once per package. CommonJS output inlines it. Runs from the package directory, after the bundler.

/** esbuild labels each file it inlines with a comment holding the file's path. */
const INLINED = /^\/\/ .*\/types\/dist\/.*$/m;

const offenders = listScripts('dist').filter(file => file.endsWith('.mjs') && INLINED.test(readFileSync(file, 'utf8')));
if (offenders.length > 0) {
  console.error(
    `check-dist-shared-types: @sodax/types is inlined in ${offenders.join(', ')}. Keep it external for ESM.`,
  );
  process.exit(1);
}
