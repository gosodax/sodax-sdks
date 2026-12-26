// Post-build gate: every chain and feature path exports its entry, and a name two paths export is one object, so
// `instanceof` holds whichever path a class was imported from.
import { readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const load = file => import(pathToFileURL(file).href);
const main = await load('dist/index.mjs');
const all = await load('dist/all.mjs');
const violations = [];

for (const [kind, record] of [
  ['chains', all.chains],
  ['features', all.features],
]) {
  const folders = readdirSync(`src/${kind}`, { withFileTypes: true }).filter(folder => folder.isDirectory());
  for (const { name } of folders) {
    const path = `${kind}/${name}`;
    const exported = await load(`dist/${path}/index.mjs`);
    if (!exported[name] || exported[name] !== record[name]) violations.push(`${path} does not export the entry \`${name}\``);
    for (const [key, value] of Object.entries(exported)) {
      if (key in main && main[key] !== value) violations.push(`${path} and the main entry export two objects as \`${key}\``);
    }
  }
}

if (violations.length > 0) {
  console.error(`check-dist-paths: ${violations.length} violation(s)\n${violations.map(line => `  ${line}`).join('\n')}`);
  process.exit(1);
}
console.log(`check-dist-paths: ${Object.keys(all.chains).length} chain paths and ${Object.keys(all.features).length} feature paths export their entry and share their objects with the main entry`);
