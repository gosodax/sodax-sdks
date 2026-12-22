// The same inputs run through upstream (scripts/capture-fixtures.ts) and through this package (test/parity.test.ts).
import { Buffer } from 'node:buffer';

type Key = { toBase58(): string; toBytes(): Uint8Array; equals(other: never): boolean };
type Instruction = {
  keys: { pubkey: Key; isSigner: boolean; isWritable: boolean }[];
  programId: Key;
  data: Uint8Array;
};
type AccountKeys = { length: number; get(index: number): Key | undefined; keySegments(): Key[][] };
type Message = {
  version: string | number;
  header: object;
  recentBlockhash: string;
  staticAccountKeys: Key[];
  compiledInstructions: { programIdIndex: number; accountKeyIndexes: number[]; data: Uint8Array }[];
  addressTableLookups: { accountKey: Key; writableIndexes: number[]; readonlyIndexes: number[] }[];
  isAccountSigner(index: number): boolean;
  isAccountWritable(index: number): boolean;
  serialize(): Uint8Array;
};
type Transaction = {
  version: string | number;
  message: Message;
  signatures: Uint8Array[];
  serialize(): Uint8Array;
};
type Signer = { publicKey: Key; secretKey: Uint8Array };

export type SolanaLibrary = {
  key(value: string | Uint8Array): Key;
  encodeKey(value: string): Uint8Array;
  findAddress(seeds: Uint8Array[], programId: string): [Key, number];
  tokenAddress(mint: string, owner: string, programId: string): Key;
  tokenAmount(data: Buffer, owner: string, programId: string): bigint;
  computeUnitLimit(units: number): Instruction;
  computeUnitPrice(microLamports: number | bigint): Instruction;
  signer(secretKey: Uint8Array): Signer;
  compile(
    payer: string,
    blockhash: string,
    instructions: { program: string; keys: AccountUse[]; data: Buffer }[],
  ): {
    transaction: Transaction;
    sign(signers: Signer[]): void;
    addSignature(key: string, signature: Uint8Array): void;
  };
  deserialize(bytes: Uint8Array): Transaction;
  accountKeys(bytes: Uint8Array, loaded: { writable: string[]; readonly: string[] }): AccountKeys;
};

export type AccountUse = { address: string; isSigner: boolean; isWritable: boolean };

const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SYSTEM = '11111111111111111111111111111111';

/** mulberry32: a seeded generator, so captures are repeatable. */
export function createRandom(seed: number) {
  let state = seed;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  const below = (limit: number): number => Math.floor(next() * limit);
  return {
    below,
    chance: (odds: number) => next() < odds,
    bytes: (length: number) => Buffer.from(Array.from({ length }, () => below(256))),
  };
}

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

/** The result, or the message of the error the call threw. */
export function attempt<T>(run: () => T): T | { error: string } {
  try {
    return run();
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

const throws = <T>(run: () => T): T | 'throws' => {
  const result = attempt(run);
  return typeof result === 'object' && result !== null && 'error' in result ? 'throws' : result;
};

function describeTransaction(transaction: Transaction, keyCount = transaction.message.staticAccountKeys.length) {
  const { message } = transaction;
  const indexes = Array.from({ length: keyCount + 1 }, (_, index) => index);
  return {
    version: transaction.version,
    header: message.header,
    blockhash: message.recentBlockhash,
    keys: message.staticAccountKeys.map(key => key.toBase58()),
    signers: indexes.map(index => message.isAccountSigner(index)),
    writable: indexes.map(index => message.isAccountWritable(index)),
    instructions: message.compiledInstructions.map(({ programIdIndex, accountKeyIndexes, data }) => ({
      programIdIndex,
      accounts: [...accountKeyIndexes],
      data: hex(data),
    })),
    lookups: message.addressTableLookups.map(lookup => ({
      table: lookup.accountKey.toBase58(),
      writable: [...lookup.writableIndexes],
      readonly: [...lookup.readonlyIndexes],
    })),
    bytes: hex(transaction.serialize()),
  };
}

function keyScenarios(library: SolanaLibrary) {
  const random = createRandom(1);
  const valid = Array.from({ length: 20 }, () => library.key(random.bytes(32)).toBase58());
  const texts = [...valid, SYSTEM, TOKEN, '', '1', '0OIl', `${TOKEN}1`, TOKEN.slice(1), ` ${TOKEN}`, 'é'];
  const inputs = [0, 1, 16, 31, 32, 33].map(length => random.bytes(length));
  const padded = [Buffer.concat([Buffer.alloc(2), random.bytes(32)]), Buffer.alloc(40)];
  return {
    texts: texts.map(text => attempt(() => hex(library.key(text).toBytes()))),
    bytes: [...inputs, ...padded].map(bytes => attempt(() => library.key(bytes).toBase58())),
    encoded: valid.map(text => hex(library.encodeKey(text))),
  };
}

function derivationScenarios(library: SolanaLibrary) {
  const random = createRandom(2);
  const key = () => library.key(random.bytes(32)).toBase58();
  const seedLengths = [[], [0], [6], [32], [6, 32], [4, 16, 1, 32], [33]];
  return {
    addresses: Array.from({ length: 8 }).flatMap(() =>
      seedLengths.map(lengths => {
        const seeds = lengths.map(length => random.bytes(length));
        const programId = key();
        return attempt(() => {
          const [address, bump] = library.findAddress(seeds, programId);
          return [address.toBase58(), bump];
        });
      }),
    ),
    tokenAddresses: Array.from({ length: 30 }, (_, index) =>
      library.tokenAddress(key(), key(), index % 2 ? TOKEN : TOKEN_2022).toBase58(),
    ),
  };
}

const ACCOUNT_SIZE = 165;

function tokenScenarios(library: SolanaLibrary) {
  const amounts = [0n, 1n, 255n, 2n ** 32n, 2n ** 53n + 1n, 2n ** 64n - 1n];
  const account = (size: number, amount: bigint, accountType: number): Buffer => {
    const data = Buffer.alloc(size, 1);
    if (size >= 72) data.writeBigUInt64LE(amount, 64);
    if (size > ACCOUNT_SIZE) data[ACCOUNT_SIZE] = accountType;
    // A length-0 extension entry ends the list, as in a real Token-2022 account.
    if (size > ACCOUNT_SIZE + 1) data.fill(0, ACCOUNT_SIZE + 1);
    return data;
  };
  const read = (data: Buffer, owner: string, programId: string) =>
    throws(() => library.tokenAmount(data, owner, programId).toString());
  return {
    amounts: amounts.map(amount => read(account(ACCOUNT_SIZE, amount, 0), TOKEN, TOKEN)),
    extended: amounts.map(amount => read(account(ACCOUNT_SIZE + 40, amount, 2), TOKEN_2022, TOKEN_2022)),
    wrongOwner: read(account(ACCOUNT_SIZE, 5n, 0), TOKEN, TOKEN_2022),
    sizes: [0, 82, 164, 166, 355, 356].map(size => read(account(size, 7n, 2), TOKEN_2022, TOKEN_2022)),
    accountTypes: [0, 1, 2, 3].map(type => read(account(200, 7n, type), TOKEN_2022, TOKEN_2022)),
  };
}

function instructionScenarios(library: SolanaLibrary) {
  const describe = (run: () => Instruction) =>
    attempt(() => {
      const { programId, keys, data } = run();
      return { program: programId.toBase58(), keys: keys.length, data: hex(data) };
    });
  return {
    limits: [0, 1, 1_000_000, 1_400_000, 2 ** 32 - 1].map(units => describe(() => library.computeUnitLimit(units))),
    prices: [0, 1, 5_000, 2 ** 40, 2n ** 64n - 1n].map(price => describe(() => library.computeUnitPrice(price))),
  };
}

function messageScenarios(library: SolanaLibrary) {
  const random = createRandom(3);
  return Array.from({ length: 60 }, (_, round) => {
    const signers = Array.from({ length: 1 + random.below(3) }, () => library.signer(Buffer.from(random.bytes(32))));
    const [payer] = signers;
    if (!payer) throw new Error('A transaction needs a payer');
    const strangers = Array.from({ length: 2 + random.below(8) }, () => library.key(random.bytes(32)).toBase58());
    const uses = (): AccountUse[] =>
      Array.from({ length: random.below(round === 7 ? 200 : 10) }, () => {
        const isSigner = random.chance(0.3);
        const pool = isSigner ? signers.map(signer => signer.publicKey.toBase58()) : strangers;
        return { address: pool[random.below(pool.length)] ?? SYSTEM, isSigner, isWritable: random.chance(0.5) };
      });
    const instructions = Array.from({ length: random.below(5) }, () => ({
      program: strangers[random.below(strangers.length)] ?? SYSTEM,
      keys: uses(),
      data: random.bytes(random.below(round % 10 === 0 ? 1500 : 120)),
    }));
    const blockhash = library.key(random.bytes(32)).toBase58();
    return attempt(() => {
      const compiled = library.compile(payer.publicKey.toBase58(), blockhash, instructions);
      const unsigned = describeTransaction(compiled.transaction);
      const required = new Set(unsigned.keys.filter((_, index) => unsigned.signers[index]));
      compiled.sign(signers.filter(signer => required.has(signer.publicKey.toBase58())));
      const signed = compiled.transaction.serialize();
      compiled.addSignature(payer.publicKey.toBase58(), Buffer.alloc(64, round));
      return {
        unsigned,
        signed: hex(signed),
        added: hex(compiled.transaction.serialize()),
        roundTrip: describeTransaction(library.deserialize(signed)).bytes === hex(signed),
      };
    });
  });
}

function signingErrorScenarios(library: SolanaLibrary) {
  const random = createRandom(4);
  const payer = library.signer(random.bytes(32));
  const stranger = library.signer(random.bytes(32));
  const compile = (blockhash: string) => library.compile(payer.publicKey.toBase58(), blockhash, []);
  return {
    stranger: attempt(() => compile(TOKEN).sign([stranger])),
    strangerSignature: attempt(() => compile(TOKEN).addSignature(stranger.publicKey.toBase58(), Buffer.alloc(64))),
    shortSignature: attempt(() => compile(TOKEN).addSignature(payer.publicKey.toBase58(), Buffer.alloc(63))),
    badBlockhash: throws(() => hex(compile('abc').transaction.serialize())),
  };
}

/** Hand-encoded wire bytes: legacy and v0 messages, with lookup tables and with damage. */
function wireScenarios(library: SolanaLibrary) {
  const random = createRandom(5);
  const list = (items: Uint8Array[]): Buffer => Buffer.concat([Uint8Array.of(items.length), ...items]);
  const indexes = (count: number): Buffer => list(Array.from({ length: count }, (_, index) => Uint8Array.of(index)));
  const encode = (version: number | undefined, keyCount: number, lookups: [number, number][]): Buffer => {
    const instruction = Buffer.concat([Uint8Array.of(keyCount - 1), indexes(keyCount), list([random.bytes(1)])]);
    return Buffer.concat([
      list([random.bytes(64), random.bytes(64)]),
      version === undefined ? Buffer.alloc(0) : Uint8Array.of(0x80 | version),
      Uint8Array.of(2, 1, 1),
      list(Array.from({ length: keyCount }, () => random.bytes(32))),
      random.bytes(32),
      list([instruction]),
      version === undefined
        ? Buffer.alloc(0)
        : list(lookups.map(([w, r]) => Buffer.concat([random.bytes(32), indexes(w), indexes(r)]))),
    ]);
  };
  const legacy = encode(undefined, 5, []);
  const lookedUp = encode(0, 4, [
    [2, 1],
    [0, 3],
  ]);
  const damaged = [
    Buffer.alloc(0),
    legacy.subarray(0, 40),
    legacy.subarray(0, -1),
    lookedUp.subarray(0, -2),
    encode(5, 3, []),
  ];
  const loaded = {
    writable: Array.from({ length: 2 }, () => library.key(random.bytes(32)).toBase58()),
    readonly: Array.from({ length: 4 }, () => library.key(random.bytes(32)).toBase58()),
  };
  const accountKeys = library.accountKeys(lookedUp, loaded);
  return {
    legacy: describeTransaction(library.deserialize(legacy)),
    v0: describeTransaction(library.deserialize(encode(0, 6, []))),
    lookedUp: describeTransaction(library.deserialize(lookedUp), 10),
    accountKeys: {
      length: accountKeys.length,
      keys: Array.from({ length: 12 }, (_, index) => accountKeys.get(index)?.toBase58() ?? null),
      segments: accountKeys.keySegments().map(segment => segment.length),
    },
    missingLookups: throws(() => library.accountKeys(lookedUp, { writable: [], readonly: [] }).length),
    damaged: damaged.map(bytes => throws(() => library.deserialize(bytes).version)),
  };
}

export function runScenarios(library: SolanaLibrary) {
  return {
    keys: keyScenarios(library),
    derivation: derivationScenarios(library),
    token: tokenScenarios(library),
    instructions: instructionScenarios(library),
    messages: messageScenarios(library),
    signingErrors: signingErrorScenarios(library),
    wire: wireScenarios(library),
  };
}
