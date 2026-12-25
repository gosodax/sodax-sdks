import { readFileSync } from 'node:fs';
import { listScripts } from './check-dist-node-globals.mjs';

// Post-build gate: built files must import `@sodax/types`, or an app with several SODAX packages ships its tables once
// per package. Runs from the package directory, after the bundler.

/** Rolldown labels each file it inlines with a comment holding the file's path. */
const INLINED = /^\/\/ .*\/types\/dist\/.*$/m;

const offenders = listScripts('dist').filter(file => INLINED.test(readFileSync(file, 'utf8')));
if (offenders.length > 0) {
  console.error(`check-dist-shared-types: @sodax/types is inlined in ${offenders.join(', ')}. Keep it external.`);
  process.exit(1);
}
