import assert from 'node:assert/strict';
import test from 'node:test';
import { castsByPackage, compareToBaseline, loweredBaseline } from './check-type-casts.mjs';

const cast = (path, line, category = 'lint/nursery/noUnsafeTypeAssertion') => ({
  category,
  location: { path, start: { line } },
});

test('counts casts per package and keeps where they are', () => {
  const report = { diagnostics: [cast('packages/sdk/src/a.ts', 3), cast('packages/types/src/b.ts', 7)] };
  assert.deepEqual(castsByPackage(report), { sdk: ['packages/sdk/src/a.ts:3'], types: ['packages/types/src/b.ts:7'] });
});

test('ignores tests, test helpers, files outside src and other rules', () => {
  const report = {
    diagnostics: [
      cast('packages/sdk/src/a.test.ts', 1),
      cast('packages/sdk/src/a.test.tsx', 1),
      cast('packages/sdk/src/test-utils/a.ts', 1),
      cast('packages/sdk/src/e2e-tests/a.ts', 1),
      cast('packages/sdk/tsdown.config.ts', 1),
      cast('packages/sdk/src/a.ts', 1, 'lint/suspicious/noExplicitAny'),
    ],
  };
  assert.deepEqual(castsByPackage(report), {});
});

test('a package that matches its baseline passes', () => {
  assert.deepEqual(compareToBaseline({ sdk: ['a', 'b'] }, { sdk: 2 }), []);
});

test('an added cast and an unrecorded removal both differ', () => {
  assert.deepEqual(compareToBaseline({ sdk: ['a', 'b'] }, { sdk: 1, types: 4 }), [
    { pkg: 'sdk', count: 2, allowed: 1 },
    { pkg: 'types', count: 0, allowed: 4 },
  ]);
});

test('a package without a baseline entry allows no casts', () => {
  assert.deepEqual(compareToBaseline({ fresh: ['a'] }, {}), [{ pkg: 'fresh', count: 1, allowed: 0 }]);
});

test('updating lowers counts, drops empty packages and never raises or adds one', () => {
  assert.deepEqual(loweredBaseline({ sdk: ['a'], dapp: ['a', 'b'], fresh: ['a'] }, { sdk: 3, dapp: 1, types: 2 }), {
    sdk: 1,
    dapp: 1,
  });
});
