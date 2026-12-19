// Captures the parity fixtures in test/fixtures/ from the upstream ton-org packages.
//
//   node scripts/capture-fixtures.mjs <dir whose node_modules has @ton/core, @ton/crypto and @ton/ton>
//
// The cases come from test/fixtures/cases.json; test/parity.test.ts replays them against this package.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const upstreamDir = process.argv[2];
if (!upstreamDir) throw new Error('usage: node scripts/capture-fixtures.mjs <dir with upstream node_modules>');
const require = createRequire(join(upstreamDir, 'package.json'));
const core = require('@ton/core');
const crypto = require('@ton/crypto');
const ton = require('@ton/ton');
const { Address, beginCell, Cell, contractAddress, internal, external, storeMessage, SendMode } = core;

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures');
const cases = JSON.parse(readFileSync(join(fixturesDir, 'cases.json'), 'utf8'));

function attempt(fn) {
  try {
    return fn();
  } catch {
    return { throws: true };
  }
}

function build(program) {
  const b = beginCell();
  for (const [op, ...args] of program) {
    if (op === 'bit') b.storeBit(args[0]);
    else if (op === 'uint') b.storeUint(BigInt(args[0]), args[1]);
    else if (op === 'int') b.storeInt(BigInt(args[0]), args[1]);
    else if (op === 'coins') b.storeCoins(BigInt(args[0]));
    else if (op === 'buffer') b.storeBuffer(Buffer.from(args[0], 'hex'));
    else if (op === 'address') b.storeAddress(args[0] === null ? null : Address.parse(args[0]));
    else if (op === 'ref') b.storeRef(build(args[0]));
    else if (op === 'maybeRef') b.storeMaybeRef(args[0] === null ? null : build(args[0]));
    else throw new Error(`unknown op ${op}`);
  }
  return b.endCell();
}

function describeCell(cell) {
  return {
    hash: cell.hash().toString('hex'),
    depth: cell.depth(),
    boc: cell.toBoc().toString('hex'),
    bocIdx: cell.toBoc({ idx: true, crc32: false }).toString('hex'),
    bocBare: cell.toBoc({ idx: false, crc32: false }).toString('hex'),
  };
}

function read(cell, program) {
  const s = cell.beginParse();
  const out = [];
  for (const op of program) {
    if (op === 'bit') out.push(s.loadBit());
    else if (op === 'uint32') out.push(s.loadUint(32));
    else if (op === 'uint64') out.push(s.loadUintBig(64).toString());
    else if (op === 'coins') out.push(s.loadCoins().toString());
    else if (op === 'address') out.push(s.loadAddress().toRawString());
    else if (op === 'buffer32') out.push(s.loadBuffer(32).toString('hex'));
    else if (op === 'ref') out.push(s.loadRef().hash().toString('hex'));
    else if (op === 'remainingBits') out.push(s.remainingBits);
    else if (op === 'rest') out.push(s.asCell().hash().toString('hex'));
    else throw new Error(`unknown read op ${op}`);
  }
  return out;
}

const addresses = cases.addresses.map(src =>
  attempt(() => {
    const a = Address.parse(src);
    const friendly = Address.isFriendly(src) ? Address.parseFriendly(src) : null;
    return {
      raw: a.toRawString(),
      workChain: a.workChain,
      hash: a.hash.toString('hex'),
      default: a.toString(),
      nonBounceable: a.toString({ bounceable: false }),
      notUrlSafe: a.toString({ urlSafe: false }),
      testOnly: a.toString({ testOnly: true, bounceable: false }),
      isBounceable: friendly?.isBounceable ?? null,
      isTestOnly: friendly?.isTestOnly ?? null,
    };
  }),
);

const cells = cases.cells.map(program => attempt(() => describeCell(build(program))));

// A case with `fromCell` parses the BoC upstream serialized for that entry of `cases.cells`.
const parsed = cases.bocs.map(({ boc, fromCell, read: program }) => {
  const input = fromCell === undefined ? boc : describeCell(build(cases.cells[fromCell])).boc;
  return {
    boc: input,
    ...attempt(() => {
      const roots = Cell.fromBoc(Buffer.from(input, 'hex'));
      return { roots: roots.map(describeCell), read: program ? read(roots[0], program) : null };
    }),
  };
});

const keys = cases.keys.map(({ seed, messages }) => {
  const kp = crypto.keyPairFromSeed(Buffer.from(seed, 'hex'));
  const wallet = ton.WalletContractV4.create({ workchain: 0, publicKey: kp.publicKey });
  return {
    publicKey: kp.publicKey.toString('hex'),
    // Records the secret key's layout, not the key: fixtures store seeds only.
    secretKeyIsSeedAndPublicKey: kp.secretKey.toString('hex') === seed + kp.publicKey.toString('hex'),
    signatures: messages.map(m => crypto.sign(Buffer.from(m, 'hex'), kp.secretKey).toString('hex')),
    wallet: {
      address: wallet.address.toRawString(),
      walletId: wallet.walletId,
      code: wallet.init.code.hash().toString('hex'),
      data: wallet.init.data.hash().toString('hex'),
      contractAddress: contractAddress(0, wallet.init).toRawString(),
    },
  };
});

const transfers = cases.transfers.map(t => {
  const kp = crypto.keyPairFromSeed(Buffer.from(t.seed, 'hex'));
  const wallet = ton.WalletContractV4.create({ workchain: 0, publicKey: kp.publicKey });
  const transfer = wallet.createTransfer({
    seqno: t.seqno,
    timeout: t.timeout,
    secretKey: kp.secretKey,
    sendMode: t.sendMode,
    messages: t.messages.map(m =>
      internal({
        to: Address.parseFriendly(m.to).address,
        value: BigInt(m.value),
        bounce: m.bounce,
        body: m.body ? build(m.body) : undefined,
      }),
    ),
  });
  // What @ton/ton's TonClient provider sends: the StateInit rides along until the wallet is deployed.
  const ext = deploy =>
    beginCell()
      .store(storeMessage(external({ to: wallet.address, init: deploy ? wallet.init : null, body: transfer })))
      .endCell()
      .toBoc()
      .toString('hex');
  return { transfer: transfer.toBoc().toString('hex'), externalDeploy: ext(true), external: ext(false) };
});

const versions = Object.fromEntries(
  ['@ton/core', '@ton/crypto', '@ton/ton'].map(name => [name, require(`${name}/package.json`).version]),
);

writeFileSync(
  join(fixturesDir, 'upstream.json'),
  `${JSON.stringify({ versions, sendModes: { ...SendMode }, addresses, cells, parsed, keys, transfers }, null, 2)}\n`,
);
console.log(`captured fixtures from ${JSON.stringify(versions)}`);
