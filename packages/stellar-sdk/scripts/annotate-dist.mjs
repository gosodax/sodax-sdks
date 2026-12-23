import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { annotatePure } from './annotate-pure.mjs';

const dist = join(import.meta.dirname, '../dist');

for (const file of readdirSync(dist, { recursive: true }).filter(name => name.endsWith('.js'))) {
  const path = join(dist, file);
  writeFileSync(path, annotatePure(readFileSync(path, 'utf8')));
}
