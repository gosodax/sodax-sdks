import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const SRC = path.resolve(import.meta.dirname, '..', 'src');

const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter(file => /\.tsx?$/.test(file))
  .map(file => ({ file, text: readFileSync(path.join(SRC, file), 'utf8') }));

const filesWhere = predicate => sources.filter(({ text }) => predicate(text)).map(({ file }) => file);

test('chain and token logos come from the SDK, not from local paths', () => {
  assert.deepEqual(
    filesWhere(text => /['"`]\/(chain|token|coin)\//.test(text)),
    [],
    'use baseChainInfo[key].logo or tokenLogo(symbol): public/ has no logo folders',
  );
});

test('every Radix dialog ignores clicks inside the Privy dialog', () => {
  assert.deepEqual(
    filesWhere(text => /['"]@radix-ui\/react-dialog['"]/.test(text) && !text.includes('isInPrivyDialog(')),
    [],
    'cancel onInteractOutside with isInPrivyDialog, or approving in Privy closes the overlay',
  );
});
