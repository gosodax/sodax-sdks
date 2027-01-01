#!/usr/bin/env node
// What an app's bundle holds, by bundler. Run from the workspace: `pnpm check:app-bundles`, after the packages are built.
//
// The apps are built outside the workspace, from a `pnpm deploy` of this package: every `@sodax/*` package is
// there as the files it publishes, and every other package at the version the lockfile pins. In each bundler setup:
//   1. each app holds the entries it lists and no other, by their markers;
//   2. the app that lists EVM and swaps adds at most its budgeted share of what the app that lists everything adds;
//   3. the app that imports one helper of a feature it does not list stays within the helper budget;
//   4. the app that lists EVM wallets adds at most its budgeted share of what the wallets of every chain type add;
//   5. each app starts in Chrome, and the app that imports more entries later has loaded none of them before, and
//      works after.
// With esbuild alone, one app for each chain type, each feature and the wallets of each chain type holds that entry
// and what it requires.
// A size is the scripts Chrome loads to start the app, gzipped, less the same for the app without the SDK.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEPLOYED = '--deployed';

function deployAndRun() {
  const dir = mkdtempSync(path.join(tmpdir(), 'bundle-fixtures-'));
  try {
    execFileSync('pnpm', ['--filter', 'bundle-fixtures', 'deploy', '--legacy', '--prod', dir], {
      cwd: HERE,
      stdio: 'inherit',
    });
    execFileSync(process.execPath, [path.join(dir, 'check.mjs'), DEPLOYED], { stdio: 'inherit' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function check() {
  const { chromium } = await import('playwright-core');
  const { BUNDLERS } = await import('./bundlers.mjs');
  const { start } = await import('./browser.mjs');
  const { entriesIn, markerViolations, measure, scriptsIn, sizeViolations, walletsIn } = await import('./measure.mjs');

  const budgets = JSON.parse(readFileSync(path.join(HERE, 'budgets.json'), 'utf8'));
  const entries = entriesIn(path.dirname(createRequire(import.meta.url).resolve('@sodax/sdk')));
  const wallets = walletsIn(path.dirname(fileURLToPath(import.meta.resolve('@sodax/wallet-sdk-react'))));
  const markerOf = (kind, name) => entries.find(entry => entry.kind === kind && entry.name === name).marker;
  const listed = (chains, features) => [
    ...chains.map(name => markerOf('chains', name)),
    ...features.map(name => markerOf('features', name)),
  ];
  const everyChain = entries.filter(entry => entry.kind === 'chains').map(entry => entry.name);
  const everyFeature = entries.filter(entry => entry.kind === 'features').map(entry => entry.name);

  /** The markers each app must hold, and for an app that imports entries later, the ones it must not load to start. */
  const APPS = {
    baseline: { holds: [] },
    'nothing-listed': { holds: [] },
    'evm-swaps': { holds: listed(['evm'], ['swaps']) },
    everything: { holds: listed(everyChain, everyFeature) },
    'all-chains-swaps': { holds: listed(everyChain, ['swaps']) },
    helper: { holds: [] },
    'add-later': {
      holds: listed(['evm', 'solana'], ['swaps', 'moneyMarket']),
      later: listed(['solana'], ['moneyMarket']),
    },
    'wallet-hook': { holds: [] },
    'wallet-evm': { holds: ['sodax:wallets:evm'] },
    'wallet-everything': { holds: wallets.map(({ marker }) => marker) },
  };

  const violations = [];
  const rows = [];
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome' });
  try {
    for (const [bundler, { build, splits }] of Object.entries(BUNDLERS)) {
      const bytes = {};
      for (const [app, { holds, later }] of Object.entries(APPS)) {
        const fail = problem => violations.push(`${bundler}, ${app}: ${problem}`);
        const work = path.join(HERE, 'work', bundler.replace(/\W+/g, '-'), app);
        const out = await build({ file: path.join(HERE, 'apps', `${app}.js`), work });
        for (const problem of markerViolations(measure(scriptsIn(out)).markers, holds)) fail(problem);

        const run = await start(browser, out);
        bytes[app] = measure(run.atStart).bytes;
        for (const error of run.errors) fail(`the page threw: ${error}`);
        if (!run.started) fail('the app did not start');
        if (later) {
          if (run.addedLater !== true) fail('the entries imported later did not make a working instance');
          const early = splits ? measure(run.atStart).markers.filter(marker => later.includes(marker)) : [];
          for (const marker of early) fail(`loads ${marker} to start, before the app imports it`);
        }
      }
      violations.push(...sizeViolations(bytes, budgets[bundler]).map(problem => `${bundler}: ${problem}`));
      rows.push({ bundler, ...bytes });
    }
  } finally {
    await browser.close();
  }

  const single = path.join(HERE, 'work', 'single');
  mkdirSync(single, { recursive: true });
  for (const { kind, name } of entries) {
    const entry = (await import(`@sodax/sdk/${kind}/${name}`))[name];
    const chains = kind === 'chains' ? [name] : (entry.requires ?? []);
    const features = kind === 'features' ? [name] : [];
    const file = path.join(single, `${kind}-${name}.js`);
    writeFileSync(
      file,
      [
        `import { Sodax } from '@sodax/sdk';`,
        ...chains.map(each => `import { ${each} } from '@sodax/sdk/chains/${each}';`),
        ...features.map(each => `import { ${each} } from '@sodax/sdk/features/${each}';`),
        `globalThis.fixture = new Sodax({ chains: { ${chains.join(', ')} }, features: { ${features.join(', ')} } });`,
        '',
      ].join('\n'),
    );
    const out = await BUNDLERS['esbuild, one file'].build({ file, work: path.join(single, `${kind}-${name}`) });
    for (const problem of markerViolations(measure(scriptsIn(out)).markers, listed(chains, features))) {
      violations.push(`esbuild, the app that lists ${kind}/${name} alone: ${problem}`);
    }
  }

  for (const { name, marker } of wallets) {
    const file = path.join(single, `wallets-${name}.js`);
    writeFileSync(
      file,
      `import { SodaxChainWalletsProvider } from '@sodax/wallet-sdk-react';
import { ${name}Wallets } from '@sodax/wallet-sdk-react/xchains/${name}';
globalThis.fixture = [SodaxChainWalletsProvider, { ${name.toUpperCase()}: ${name}Wallets }];
`,
    );
    const out = await BUNDLERS['esbuild, one file'].build({ file, work: path.join(single, `wallets-${name}`) });
    for (const problem of markerViolations(measure(scriptsIn(out)).markers, [marker])) {
      violations.push(`esbuild, the app that lists the wallets of ${name} alone: ${problem}`);
    }
  }

  const kb = bytes => `${(bytes / 1024).toFixed(1)} KB`;
  console.log('\nScripts of each app, gzipped, less the app without the SDK:');
  for (const { bundler, baseline, ...apps } of rows) {
    const added = app => apps[app] - baseline;
    const share = ((added('evm-swaps') / added('everything')) * 100).toFixed(1);
    console.log(
      `  ${bundler.padEnd(18)} nothing listed ${kb(added('nothing-listed'))}, EVM and swaps ${kb(added('evm-swaps'))} ` +
        `(${share}% of everything, ${kb(added('everything'))}), every chain and swaps ${kb(added('all-chains-swaps'))}, ` +
        `one helper ${added('helper')} B, without the SDK ${kb(baseline)}`,
    );
    const wallet = app => kb(apps[app] - apps['wallet-hook']);
    console.log(
      `${' '.repeat(21)}over React and one wallet hook: EVM wallets ${wallet('wallet-evm')}, every chain type's wallets ${wallet('wallet-everything')}`,
    );
  }
  if (violations.length > 0) {
    console.error(
      `\ncheck-app-bundles: ${violations.length} violation(s)\n${violations.map(line => `  ${line}`).join('\n')}`,
    );
    process.exit(1);
  }
  console.log(
    `\ncheck-app-bundles: in ${rows.length} bundler setups each app holds the entries it lists and no other, within the budgets, and starts in Chrome; ` +
      `each of the ${entries.length + wallets.length} entries alone brings itself and what it requires.`,
  );
}

if (process.argv.includes(DEPLOYED)) await check();
else deployAndRun();
