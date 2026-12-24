#!/usr/bin/env node
// Chain-folder gate for @sodax/sdk, run from the package dir as the tail of its `checkTs` script.
// A file in src/chains/<family>/ may import its own family and shared code, never another family:
// an app that leaves a chain out must be able to drop that chain's folder as a unit.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CHAINS_DIR = path.join('src', 'chains');
// Relative specifiers of static, dynamic and type imports, re-exports, `require` and `vi.*` module mocks.
const RELATIVE_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|\bvi\.\w+\s*(?:<[^>]*>)?\(\s*)(['"])(\.{1,2}\/[^'"]+)\1/g;

/** The family folder `file` belongs to, or undefined for a file outside src/chains/<family>/. */
export function familyOf(file) {
  const parts = path.relative(CHAINS_DIR, file).split(path.sep);
  return parts.length > 1 && parts[0] !== '..' ? parts[0] : undefined;
}

/** Imports in `source`, the text of `file`, that reach into another chain family's folder. */
export function crossFamilyImports(file, source) {
  const family = familyOf(file);
  if (!family) return [];
  const found = [];
  for (const [index, line] of source.split('\n').entries()) {
    for (const match of line.matchAll(RELATIVE_SPECIFIER)) {
      const target = familyOf(path.normalize(path.join(path.dirname(file), match[2])));
      if (target && target !== family) found.push({ file, line: index + 1, specifier: match[2], family, target });
    }
  }
  return found;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const files = readdirSync(CHAINS_DIR, { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile() && /\.(?:ts|tsx|mts|cts)$/.test(entry.name))
    .map(entry => path.join(entry.parentPath, entry.name));
  const violations = files.flatMap(file => crossFamilyImports(file, readFileSync(file, 'utf8')));
  for (const { file, line, specifier, family, target } of violations) {
    console.error(`${file}:${line} chain family "${family}" imports "${target}" through '${specifier}'`);
  }
  if (violations.length > 0) {
    console.error(
      `check-sdk-chain-boundaries: ${violations.length} import(s) cross a chain family. Move what both families need into src/shared.`,
    );
    process.exit(1);
  }
  console.log(`check-sdk-chain-boundaries: ${files.length} files in src/chains import no other chain family`);
}
