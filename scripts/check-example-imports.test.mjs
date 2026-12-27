import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findViolations, pathsOfMovedNames, showsOlderCode } from './check-example-imports.mjs';

const RECORD = [
  '// === @sodax/sdk ===',
  '',
  'export type { SwapService };',
  'export type { SharedByTwo };',
  'export { Sodax };',
  'export { CreateIntentParams };',
  '',
  '// === @sodax/sdk/chains/evm ===',
  '',
  'export { evm };',
  'export { SharedByTwo };',
  '',
  '// === @sodax/sdk/features/swaps ===',
  '',
  'export { CreateIntentParams };',
  'export { SwapService };',
  'export { SharedByTwo };',
  'export { swaps };',
].join('\n');

const movedNames = pathsOfMovedNames(RECORD);
const fenced = (code, language = 'ts') => `Some prose.\n\n\`\`\`${language}\n${code}\n\`\`\`\n`;
const violationsIn = (code, language) => findViolations(fenced(code, language), movedNames);

test('a moved name is a run-time name the main entry exports as a type only, with the one path that exports it', () => {
  assert.deepEqual([...movedNames], [['SwapService', '@sodax/sdk/features/swaps']]);
});

test('an example that follows the rule passes', () => {
  const code = [
    "import { Sodax, type CreateIntentParams } from '@sodax/sdk';",
    "import type { SwapService as Service } from '@sodax/sdk';",
    "import { evm } from '@sodax/sdk/chains/evm';",
    "import { SwapService, swaps } from '@sodax/sdk/features/swaps';",
    'const sodax = new Sodax({ chains: { evm }, features: { swaps: swaps.with({ partnerFee }) }, logger });',
  ].join('\n');
  assert.deepEqual(violationsIn(code), []);
});

test('a run-time name imported from the main entry is reported with its path', () => {
  assert.deepEqual(violationsIn("import { Sodax, SwapService as Service } from '@sodax/sdk';"), [
    'imports `SwapService` from `@sodax/sdk`: import it from `@sodax/sdk/features/swaps`',
  ]);
  assert.deepEqual(violationsIn("import {\n  Sodax,\n  type SwapService,\n} from '@sodax/sdk';"), []);
});

test('`new Sodax` without the two options is reported, in a fence and in prose', () => {
  assert.deepEqual(violationsIn('const sodax = new Sodax();'), ['`new Sodax()` is not handed `chains` and `features`']);
  assert.deepEqual(violationsIn('new Sodax({ chains: { evm }, logger });', 'tsx'), [
    '`new Sodax({ chains: { evm }, logger })` is not handed `features`',
  ]);
  assert.deepEqual(findViolations('Create it with `new Sodax({ apiKey })`.', movedNames), [
    '`new Sodax({ apiKey })` is not handed `chains` and `features`',
  ]);
});

test('an option nested in another does not count as one of the two', () => {
  assert.deepEqual(violationsIn('new Sodax({ analytics: { features: [] }, chains });'), [
    '`new Sodax({ analytics: { features: [] }, chains })` is not handed `features`',
  ]);
});

test('a v2 option beside the two options is reported', () => {
  assert.deepEqual(violationsIn('new Sodax({ chains, features, swaps: { partnerFee } });'), [
    '`new Sodax({ chains, features, swaps: { partnerFee …)` sets `swaps` beside the two options: settings of a feature go on its entry',
  ]);
  assert.deepEqual(violationsIn('new Sodax({ chains: { [ChainKeys.BSC_MAINNET]: { rpcUrl } }, features });'), [
    '`new Sodax({ chains: { [ChainKeys.BSC_MAINNET]: { r …)` sets a chain under `chains` by its key: settings of a chain go on the entry of its type',
  ]);
});

test('an options object typed `SodaxOptions` is read like the call', () => {
  assert.deepEqual(violationsIn('const config: SodaxOptions = { api: { baseURL } };'), [
    'the `SodaxOptions` object `{ api: { baseURL } }` is not handed `chains` and `features`',
  ]);
  assert.deepEqual(
    violationsIn('const config: SodaxOptions<typeof chains, typeof features> = { chains, features, hub: { rpcUrl } };'),
    [],
  );
});

test('options this check cannot read are left alone', () => {
  assert.deepEqual(violationsIn('new Sodax(config);\nnew Sodax({ ...config, logger });'), []);
  assert.deepEqual(findViolations('`new Sodax({ … })` takes the options.', movedNames), []);
});

test("`SodaxProvider` of dapp-kit needs `config`, and an app's own component of that name does not", () => {
  assert.deepEqual(violationsIn('<SodaxProvider>{children}</SodaxProvider>', 'tsx'), [
    '`<SodaxProvider>` is not handed `config`',
  ]);
  assert.deepEqual(violationsIn('<SodaxProvider config={sodaxConfig}>{children}</SodaxProvider>', 'tsx'), []);
  const own = "import { SodaxProvider } from '@/providers/SodaxProvider';\n<SodaxProvider>{children}</SodaxProvider>";
  assert.deepEqual(violationsIn(own, 'tsx'), []);
});

test('comments, other languages and older-version guides are not read', () => {
  assert.deepEqual(violationsIn('// before: new Sodax()\n/* new Sodax() */'), []);
  assert.deepEqual(violationsIn('- new Sodax();', 'diff'), []);
  assert.equal(showsOlderCode('packages/sdk/docs/MIGRATION_V2_TO_V3.md'), true);
  assert.equal(showsOlderCode('packages/skills/skills/sodax-sdk/migration-v1-to-v2/knowledge/README.md'), true);
  assert.equal(showsOlderCode('packages/sdk/docs/SWAPS.md'), false);
});
