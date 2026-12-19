import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Address, beginCell, Cell, contractAddress } from '../src/index.js';
import { internal, keyPairFromSeed, SendMode, sign, WalletContractV4 } from '../src/wallet.js';

// Replays test/fixtures/cases.json and compares with what the upstream ton-org packages produced
// (scripts/capture-fixtures.mjs). A mismatch is a bug in this package, not a fixture to update.
type Program = [string, ...unknown[]][];
type Cases = {
  addresses: string[];
  cells: Program[];
  bocs: { read: string[] | null }[];
  keys: { seed: string; messages: string[] }[];
  transfers: {
    seed: string;
    seqno: number;
    timeout: number;
    sendMode: number;
    messages: { to: string; value: string; bounce: boolean; body?: Program }[];
  }[];
};

type CellFixture = { throws?: true; hash: string; boc: string; bocIdx: string; bocBare: string };
type Upstream = {
  versions: Record<string, string>;
  sendModes: Record<string, unknown>;
  addresses: unknown[];
  cells: CellFixture[];
  parsed: ({ boc: string } & Record<string, unknown>)[];
  keys: unknown[];
  transfers: unknown[];
};

function readJson<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}
const cases = readJson<Cases>('cases.json');
const upstream = readJson<Upstream>('upstream.json');

function asProgram(value: unknown): Program {
  if (!Array.isArray(value)) throw new Error('expected a cell program');
  return value;
}

function attempt<T>(fn: () => T): T | { throws: true } {
  try {
    return fn();
  } catch {
    return { throws: true };
  }
}

function build(program: Program): Cell {
  const b = beginCell();
  for (const [op, ...args] of program) {
    const [a0, a1] = args;
    if (op === 'bit') b.storeBit(Boolean(a0));
    else if (op === 'uint') b.storeUint(BigInt(String(a0)), Number(a1));
    else if (op === 'int') b.storeInt(BigInt(String(a0)), Number(a1));
    else if (op === 'coins') b.storeCoins(BigInt(String(a0)));
    else if (op === 'buffer') b.storeBuffer(Buffer.from(String(a0), 'hex'));
    else if (op === 'address') b.storeAddress(a0 === null ? null : Address.parse(String(a0)));
    else if (op === 'ref') b.storeRef(build(asProgram(a0)));
    else if (op === 'maybeRef') b.storeMaybeRef(a0 === null ? null : build(asProgram(a0)));
    else throw new Error(`unknown op ${op}`);
  }
  return b.endCell();
}

function describeCell(cell: Cell) {
  return {
    hash: cell.hash().toString('hex'),
    depth: cell.depth(),
    boc: cell.toBoc().toString('hex'),
    bocIdx: cell.toBoc({ idx: true, crc32: false }).toString('hex'),
    bocBare: cell.toBoc({ idx: false, crc32: false }).toString('hex'),
  };
}

function read(cell: Cell, program: string[]): unknown[] {
  const s = cell.beginParse();
  return program.map(op => {
    if (op === 'bit') return s.loadBit();
    if (op === 'uint32') return s.loadUint(32);
    if (op === 'uint64') return s.loadUintBig(64).toString();
    if (op === 'coins') return s.loadCoins().toString();
    if (op === 'address') return s.loadAddress().toRawString();
    if (op === 'buffer32') return s.loadBuffer(32).toString('hex');
    if (op === 'ref') return s.loadRef().hash().toString('hex');
    if (op === 'remainingBits') return s.remainingBits;
    if (op === 'rest') return s.asCell().hash().toString('hex');
    throw new Error(`unknown read op ${op}`);
  });
}

describe('parity with @ton/core, @ton/crypto and @ton/ton', () => {
  it('records the upstream versions the fixtures came from', () => {
    expect(upstream.versions).toEqual({ '@ton/core': '0.63.1', '@ton/crypto': '4.0.2', '@ton/ton': '16.3.0' });
    expect({ ...SendMode }).toEqual(upstream.sendModes);
  });

  it.each(cases.addresses.map((src, i) => [src, i] as const))('address %s', (src, i) => {
    const actual = attempt(() => {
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
    });
    expect(actual).toEqual(upstream.addresses[i]);
  });

  it.each(cases.cells.map((program, i) => [i, program] as const))('cell %i builds and serializes', (i, program) => {
    expect(attempt(() => describeCell(build(program)))).toEqual(upstream.cells[i]);
  });

  it.each(cases.cells.map((_, i) => i).filter(i => !upstream.cells[i]?.throws))('cell %i parses back', i => {
    const expected = upstream.cells[i];
    if (!expected) throw new Error('missing fixture');
    for (const boc of [expected.boc, expected.bocIdx, expected.bocBare]) {
      const [root] = Cell.fromBoc(Buffer.from(boc, 'hex'));
      expect(root && describeCell(root)).toEqual(expected);
    }
  });

  it.each(cases.bocs.map((c, i) => [i, c] as const))('BoC %i parses and reads', (i, c) => {
    const expected = upstream.parsed[i];
    if (!expected) throw new Error('missing fixture');
    const actual = attempt(() => {
      const roots = Cell.fromBoc(Buffer.from(expected.boc, 'hex'));
      const [root] = roots;
      return { roots: roots.map(describeCell), read: c.read && root ? read(root, c.read) : null };
    });
    expect({ boc: expected.boc, ...actual }).toEqual(expected);
  });

  it.each(cases.keys.map((k, i) => [k.seed, i] as const))('keys, signatures and wallet-v4R2 for seed %s', (seed, i) => {
    const kp = keyPairFromSeed(Buffer.from(seed, 'hex'));
    const wallet = WalletContractV4.create({ workchain: 0, publicKey: kp.publicKey });
    expect({
      publicKey: kp.publicKey.toString('hex'),
      secretKeyIsSeedAndPublicKey: kp.secretKey.toString('hex') === seed + kp.publicKey.toString('hex'),
      signatures: cases.keys[i]?.messages.map(m => sign(Buffer.from(m, 'hex'), kp.secretKey).toString('hex')),
      wallet: {
        address: wallet.address.toRawString(),
        walletId: wallet.walletId,
        code: wallet.init.code.hash().toString('hex'),
        data: wallet.init.data.hash().toString('hex'),
        contractAddress: contractAddress(0, wallet.init).toRawString(),
      },
    }).toEqual(upstream.keys[i]);
  });

  it.each(cases.transfers.map((t, i) => [i, t] as const))('signed wallet-v4R2 transfer %i', (i, t) => {
    const kp = keyPairFromSeed(Buffer.from(t.seed, 'hex'));
    const wallet = WalletContractV4.create({ workchain: 0, publicKey: kp.publicKey });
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
    expect({
      transfer: transfer.toBoc().toString('hex'),
      externalDeploy: wallet.externalTransferBoc(transfer, true).toString('hex'),
      external: wallet.externalTransferBoc(transfer, false).toString('hex'),
    }).toEqual(upstream.transfers[i]);
  });

  it('fails on a one-bit change, so the comparison is not vacuous', () => {
    const program = cases.cells[2];
    if (!program) throw new Error('missing case');
    const changed = build([...program, ['bit', 1]]);
    expect(changed.hash().toString('hex')).not.toBe(upstream.cells[2]?.hash);
  });
});
