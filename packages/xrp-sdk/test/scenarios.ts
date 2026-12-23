import { createHash } from 'node:crypto';
import { base58xrp } from '@scure/base';

/** What the scenarios need from a library; upstream and this package each provide one. */
export type XrpLibrary = {
  seedType: (seed: string) => string | null;
  wallet: (seed: string) => {
    publicKey: string;
    address: string;
    sign: (messageHex: string) => string;
    signTransaction: (tx: object) => { tx_blob: string; hash: string };
  };
};

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Transaction = { [field: string]: Json };
export type Outcome = { tx_blob: string; hash: string } | { hash: string } | { error: string; message: string };

const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest();

/** A deterministic random source, so every library sees the same inputs. */
export class Random {
  private counter = 0;
  private readonly label: string;

  constructor(label: string) {
    this.label = label;
  }

  bytes(length: number): Uint8Array {
    const chunks: Buffer[] = [];
    for (let size = 0; size < length; size += 32) chunks.push(sha256(`${this.label}/${this.counter++}`));
    return Uint8Array.from(Buffer.concat(chunks).subarray(0, length));
  }
  hex(length: number): string {
    return Buffer.from(this.bytes(length)).toString('hex').toUpperCase();
  }
  int(limit: number): number {
    return Buffer.from(this.bytes(6)).readUIntBE(0, 6) % limit;
  }
  chance(percent: number): boolean {
    return this.int(100) < percent;
  }
  pick<T>(items: readonly T[]): T {
    const item = items[this.int(items.length)];
    if (item === undefined) throw new Error('nothing to pick from');
    return item;
  }
}

function base58check(...parts: Uint8Array[]): string {
  const payload = Buffer.concat(parts);
  return base58xrp.encode(Uint8Array.from(Buffer.concat([payload, sha256(sha256(payload)).subarray(0, 4)])));
}
const ed25519Seed = (entropy: Uint8Array) => base58check(Uint8Array.of(0x01, 0xe1, 0x4b), entropy);
const secp256k1Seed = (entropy: Uint8Array) => base58check(Uint8Array.of(0x21), entropy);
const address = (accountId: Uint8Array) => base58check(Uint8Array.of(0), accountId);
function xAddress(accountId: Uint8Array, tag?: number, prefix = [0x05, 0x44]): string {
  const tail = new Uint8Array(9);
  if (tag !== undefined) {
    tail[0] = 1;
    new DataView(tail.buffer).setUint32(1, tag, true);
  }
  return base58check(Uint8Array.from(prefix), accountId, tail);
}

const SEED = ed25519Seed(Uint8Array.from(Buffer.from('11'.repeat(16), 'hex')));
const ISSUER_ID = sha256('issuer').subarray(0, 20);
const ACCOUNT = 'raJ8s1YsReiYm53wEvZnnq2wveTDaEaSL4'; // SEED's account
const ACCOUNT_ID = base58xrp.decode(ACCOUNT).slice(1, -4);
const ISSUER = address(ISSUER_ID);
const DESTINATION = 'rBTwLga3i2gz3doX6Gva3MgEV8ZCD8jjah';
const MPT_ID = `00000001${Buffer.from(ISSUER_ID).toString('hex').toUpperCase()}`;
const HASH = Buffer.from(sha256('hash')).toString('hex').toUpperCase();

const iou = (value: Json, currency: Json = 'USD', issuer: Json = ISSUER): Json => ({ currency, issuer, value });
const mpt = (value: Json, id: Json = MPT_ID): Json => ({ mpt_issuance_id: id, value });
const memo = (fields: Json): Json => ({ Memo: fields });

const PAYMENT: Transaction = {
  TransactionType: 'Payment',
  Account: ACCOUNT,
  Destination: DESTINATION,
  Amount: '20000000',
  Memos: [memo({ MemoData: 'DEADBEEF' })],
  Sequence: 77,
  Fee: '15',
  LastLedgerSequence: 1020,
};
const TRUST_SET: Transaction = {
  TransactionType: 'TrustSet',
  Account: ACCOUNT,
  LimitAmount: iou('1000000'),
  Flags: 0x00020000,
  Sequence: 77,
  Fee: '15',
  LastLedgerSequence: 1020,
};
const payment = (fields: Transaction): Transaction => ({ ...PAYMENT, ...fields });
const trustSet = (fields: Transaction): Transaction => ({ ...TRUST_SET, ...fields });

const XRP_AMOUNTS = [
  '0',
  '1',
  '100000000000000000',
  '100000000000000001',
  '-1',
  '-0',
  '+5',
  '1.5',
  '1.0',
  '',
  ' 5',
  '5 ',
];
const ODD_NUMBERS = ['1e6', '0x10', 'abc', 'NaN', 'Infinity', '00012'];
const IOU_VALUES = [
  '0',
  '0.0',
  '-0',
  '1',
  '-1',
  '1.10',
  '100.00',
  '1234567890123456',
  '12345678901234567',
  '0.1234567890123456',
  '9999999999999999e80',
  '9999999999999999e81',
  '1e-81',
  '1e-82',
  '1.0e10',
  '1E5',
  '.5',
  '5.',
  '+5',
  '1000000000000000000000',
];
const CURRENCIES = ['EUR', 'eur', '$$$', 'XRP', 'xrp', 'Xrp', 'é€x', 'US', 'USDC', '', '0'.repeat(40)];
const HEX_CURRENCY = '524C555344000000000000000000000000000000';

/** Hand-picked transactions: every field, every limit, and input upstream refuses. */
export const namedTransactions: [name: string, tx: Transaction][] = [
  ['payment', PAYMENT],
  ['trust line', TRUST_SET],
  ...XRP_AMOUNTS.concat(ODD_NUMBERS).map((value): [string, Transaction] => [
    `drops ${JSON.stringify(value)}`,
    payment({ Amount: value }),
  ]),
  ...IOU_VALUES.concat(ODD_NUMBERS, '').map((value): [string, Transaction] => [
    `token value ${JSON.stringify(value)}`,
    payment({ Amount: iou(value) }),
  ]),
  ...['0', '1', '9223372036854775807', '9223372036854775808', '-1', '-0', '5.0', '5.5', '1e3', ''].map(
    (value): [string, Transaction] => [`MPT value ${JSON.stringify(value)}`, payment({ Amount: mpt(value) })],
  ),
  ...CURRENCIES.concat(HEX_CURRENCY, HEX_CURRENCY.toLowerCase()).flatMap((currency): [string, Transaction][] => [
    [`currency ${JSON.stringify(currency)}`, payment({ Amount: iou('1', currency) })],
    [`trust line currency ${JSON.stringify(currency)}`, trustSet({ LimitAmount: iou('1', currency) })],
  ]),
  [
    'every payment field',
    payment({
      Flags: 0x80000000 + 0x00070000,
      SourceTag: 1,
      DestinationTag: 0xffffffff,
      AccountTxnID: HASH,
      PreviousTxnID: HASH,
      InvoiceID: HASH,
      DomainID: HASH,
      NetworkID: 1025,
      OperationLimit: 5,
      TicketSequence: 9,
      Account: ISSUER,
      Delegate: ACCOUNT,
      SendMax: iou('1.5'),
      DeliverMin: '10',
      CredentialIDs: [HASH, HASH.replace(/^./, '0')],
      Paths: [
        [{ account: ISSUER }, { currency: 'EUR', issuer: ISSUER }],
        [{ currency: 'XRP' }, { issuer: ISSUER }],
      ],
      Memos: [memo({ MemoType: 'AB', MemoFormat: 'CD', MemoData: 'EF' }), memo({ MemoFormat: 'EF' })],
    }),
  ],
  [
    'every trust line field',
    trustSet({
      SourceTag: 1,
      AccountTxnID: HASH,
      NetworkID: 1025,
      OperationLimit: '5',
      TicketSequence: 9,
      Account: ISSUER,
      Delegate: ACCOUNT,
      QualityIn: 1000000000,
      QualityOut: 0,
      Memos: [memo({ MemoData: 'ab' })],
    }),
  ],
  ['null and unknown lower-case fields', payment({ Memos: null, SourceTag: null, hash: HASH, date: 1, Flags: null })],
  ['empty memo', payment({ Memos: [memo({ MemoData: '' })] })],
  ['another account, as with a regular key', payment({ Account: ISSUER })],
  ['flag added in xrpl 6', payment({ Flags: 0x00090000 })],
  ['unknown field', payment({ Bogus: 1 })],
  ['DeliverMax', payment({ DeliverMax: '1' })],
  ['TxnSignature', payment({ TxnSignature: 'AB' })],
  ['Signers', payment({ Signers: [] })],
  ['given signing key', payment({ SigningPubKey: 'ED00' })],
  ['inner batch flag', payment({ Flags: 0x40000000 })],
  ['no type', payment({ TransactionType: null })],
  ['unknown type', payment({ TransactionType: 'Bogus' })],
  ['type toString', payment({ TransactionType: 'toString' })],
  ...['Account', 'Destination', 'Amount', 'Fee', 'Sequence', 'LastLedgerSequence'].map(
    (field): [string, Transaction] => [`no ${field}`, payment({ [field]: null })],
  ),
  ['no LimitAmount', trustSet({ LimitAmount: null })],
  ['XRP LimitAmount', trustSet({ LimitAmount: '5' })],
  ['MPT LimitAmount', trustSet({ LimitAmount: mpt('5') })],
  ['X-address account', payment({ Account: xAddress(ACCOUNT_ID) })],
  ['X-address account with tag', payment({ Account: xAddress(ACCOUNT_ID, 5) })],
  ['X-address account with two tags', payment({ Account: xAddress(ACCOUNT_ID, 5), SourceTag: 5 })],
  ['X-address destination with tag', payment({ Destination: xAddress(ISSUER_ID, 0xffffffff) })],
  ['X-address destination with tag 0', payment({ Destination: xAddress(ISSUER_ID, 0) })],
  ['X-address destination with two tags', payment({ Destination: xAddress(ISSUER_ID, 5), DestinationTag: 5 })],
  ['X-address destination and separate tag', payment({ Destination: xAddress(ISSUER_ID), DestinationTag: 5 })],
  ['testnet X-address', payment({ Destination: xAddress(ISSUER_ID, 5, [0x04, 0x93]) })],
  ['X-address with a wrong prefix', payment({ Destination: xAddress(ISSUER_ID, 5, [0x05, 0x45]) })],
  ['X-address issuer', payment({ Amount: iou('1', 'USD', xAddress(ISSUER_ID)) })],
  ['X-address issuer with tag', payment({ Amount: iou('1', 'USD', xAddress(ISSUER_ID, 5)) })],
  ['X-address delegate', payment({ Account: ISSUER, Delegate: xAddress(ACCOUNT_ID) })],
  ['X-address delegate with tag', payment({ Account: ISSUER, Delegate: xAddress(ACCOUNT_ID, 5) })],
  ['delegate is the account', payment({ Delegate: ACCOUNT })],
  ['hex account', payment({ Account: 'AB'.repeat(20) })],
  ['empty account', payment({ Account: '' })],
  ['hex destination', payment({ Destination: 'AB'.repeat(20) })],
  ['address with a typo', payment({ Destination: DESTINATION.replace('L', 'M') })],
  ['account with a typo', payment({ Account: ACCOUNT.replace(/.$/, '2') })],
  ['seed as an address', payment({ Destination: SEED })],
  ...[
    [],
    [memo({})],
    [memo({ MemoData: 'XY' })],
    [memo({ MemoData: 'ABC' })],
    [memo({ MemoData: null })],
    [memo({ Data: 'AB' })],
    [{}],
    ['AB'],
    'AB',
    [{ ...{ Memo: { MemoData: 'AB' } }, extra: 1 }],
    [memo({ MemoData: 'AB'.repeat(192) })],
    [memo({ MemoData: 'AB'.repeat(193) })],
    [memo({ MemoData: 'AB'.repeat(12480) })],
    [memo({ MemoData: 'AB'.repeat(12481) })],
  ].map((memos: Json, index): [string, Transaction] => [`memos ${index}`, payment({ Memos: memos })]),
  ...[
    [],
    [[]],
    [[{}]],
    [[{ account: ISSUER, issuer: ISSUER }]],
    [[{ account: 5 }]],
    [[{ currency: 'EUR', mpt_issuance_id: MPT_ID }]],
    [[{ mpt_issuance_id: MPT_ID }]],
    [[{ issuer: ISSUER, mpt_issuance_id: MPT_ID }]],
    [[{ issuer: DESTINATION, mpt_issuance_id: MPT_ID }]],
    [[{ account: '' }]],
    [[{ currency: 'USDC' }]],
    [[{ account: ISSUER }], []],
    [{ account: ISSUER }],
    'paths',
  ].map((paths: Json, index): [string, Transaction] => [`paths ${index}`, payment({ Paths: paths })]),
  ...[[], [HASH], [HASH, HASH], ['AB'], [5], HASH, Array.from({ length: 9 }, (_, index) => `${index}`.repeat(64))].map(
    (ids: Json, index): [string, Transaction] => [`credentials ${index}`, payment({ CredentialIDs: ids })],
  ),
  ...['AB', `${HASH}A`, HASH.toLowerCase(), 'Z'.repeat(64), '', 5].flatMap(
    (hash: Json, index): [string, Transaction][] => [
      [`invoice ${index}`, payment({ InvoiceID: hash })],
      [`domain ${index}`, payment({ DomainID: hash })],
      [`account transaction ${index}`, payment({ AccountTxnID: hash })],
    ],
  ),
  ...[
    'Sequence',
    'SourceTag',
    'DestinationTag',
    'Flags',
    'LastLedgerSequence',
    'OperationLimit',
    'TicketSequence',
  ].flatMap(field =>
    [0, 0xffffffff, 0x100000000, -1, 1.5, '5', {}, true].map((value: Json): [string, Transaction] => [
      `${field} ${JSON.stringify(value)}`,
      payment({ [field]: value }),
    ]),
  ),
  ['quality as text', trustSet({ QualityIn: '1' })],
  ['send max of another type', payment({ SendMax: 5 })],
  ['deliver min without its flag', payment({ DeliverMin: '1' })],
  ['deliver min with another flag', payment({ DeliverMin: '1', Flags: 0x00010000 })],
  ['deliver min of another type', payment({ DeliverMin: 5, Flags: 0x00020000 })],
  ['amount of another type', payment({ Amount: 5 })],
  ['amount with a missing key', payment({ Amount: { currency: 'USD', value: '1' } })],
  ['numeric token value', payment({ Amount: iou(5) })],
  ['numeric fee', payment({ Fee: 5 })],
  ['text flags', payment({ Flags: '' })],
  ['text operation limit', payment({ OperationLimit: 'abc' })],
];

function randomAmount(random: Random): Json {
  const digits = `${random.int(9) + 1}${random.int(10 ** random.int(15))}`;
  if (random.chance(40)) return digits;
  if (random.chance(20)) return mpt(digits);
  const value = random.pick([
    digits,
    `${digits}e${random.int(160) - 80}`,
    `0.000${digits}`,
    `-${digits}`,
    `${digits}.00`,
  ]);
  return iou(value, random.pick(['USD', 'a?z', HEX_CURRENCY, random.hex(20)]), address(random.bytes(20)));
}

const randomHop = (random: Random): Json =>
  random.pick<Json>([
    { account: address(random.bytes(20)) },
    { currency: random.pick(['EUR', 'XRP', random.hex(20)]) },
    { currency: 'JPY', issuer: address(random.bytes(20)) },
    { issuer: address(random.bytes(20)) },
  ]);

const list = <T>(random: Random, max: number, item: (random: Random) => T): T[] =>
  Array.from({ length: random.int(max) + 1 }, () => item(random));

/** A valid transaction with a random choice of fields. */
export function randomTransaction(random: Random): Transaction {
  const uint32 = () => random.int(2 ** 32);
  const maybe = (percent: number, fields: () => Transaction): Transaction => (random.chance(percent) ? fields() : {});
  const common: Transaction = {
    Account: ACCOUNT,
    Fee: String(random.int(1e6)),
    Sequence: uint32(),
    LastLedgerSequence: uint32(),
    ...maybe(30, () => ({ SourceTag: uint32() })),
    ...maybe(20, () => ({ AccountTxnID: random.hex(32) })),
    ...maybe(20, () => ({ NetworkID: uint32() })),
    ...maybe(20, () => ({ TicketSequence: uint32() })),
    ...maybe(20, () => ({ Account: address(random.bytes(20)), Delegate: ACCOUNT })),
    ...maybe(50, () => ({
      Memos: list(random, 3, () =>
        memo({ MemoData: random.hex(random.int(300)), ...maybe(30, () => ({ MemoType: random.hex(8) })) }),
      ),
    })),
  };
  const flags = random.int(2 ** 19); // Stops below tfSponsorCreatedAccount, new in xrpl 6
  if (random.chance(25)) {
    return {
      TransactionType: 'TrustSet',
      LimitAmount: randomAmount(random),
      ...common,
      Flags: flags,
      ...maybe(30, () => ({ QualityIn: uint32() })),
      ...maybe(30, () => ({ QualityOut: uint32() })),
    };
  }
  return {
    ...common,
    TransactionType: 'Payment',
    Destination: random.pick([address(random.bytes(20)), xAddress(random.bytes(20), uint32())]),
    Amount: randomAmount(random),
    ...maybe(40, () => ({ SendMax: randomAmount(random) })),
    ...maybe(30, () => ({ Flags: flags })),
    ...maybe(20, () => ({ InvoiceID: random.hex(32) })),
    ...maybe(20, () => ({ DomainID: random.hex(32) })),
    ...maybe(30, () => ({ Paths: list(random, 3, () => list(random, 4, randomHop)) })),
    ...maybe(20, () => ({ CredentialIDs: list(random, 3, () => random.hex(32)) })),
    ...maybe(20, () => ({ DeliverMin: randomAmount(random), Flags: flags | 0x00020000 })),
  };
}

const JUNK: readonly Json[] = [
  null,
  '',
  '0',
  '7',
  'AB',
  'abc',
  'Z',
  0,
  3,
  -1,
  2.5,
  2 ** 33,
  true,
  false,
  [],
  {},
  [[]],
  [{}],
  HASH,
  ISSUER,
  SEED,
  '1.50',
  iou('2.50'),
  iou(3),
  iou('1', 'xrp'),
  mpt('4'),
  mpt('4.0'),
  { tfPartialPayment: true },
  [memo({ MemoData: 'AB' })],
];

/** A valid transaction with one or two fields replaced by something else. */
export function brokenTransaction(random: Random): Transaction {
  const tx = randomTransaction(random);
  for (let count = random.int(2); count >= 0; count--) {
    const field = random.pick([...Object.keys(tx), 'Memos', 'Paths', 'SendMax', 'Flags', 'PreviousTxnID']);
    tx[field] = random.pick(JUNK);
  }
  // Upstream writes empty flags as 0; the named transactions cover that this package refuses them.
  if (tx.Flags === '') tx.Flags = 0;
  return tx;
}

function outcome(run: () => Outcome): Outcome {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return { error: error.name, message: error.message };
  }
}

export function runScenarios(library: XrpLibrary) {
  const keys = new Random('keys');
  const { address: signer, ...wallet } = library.wallet(SEED);
  const sign = (tx: Transaction) => wallet.signTransaction(tx);
  const signRandom = (label: string, create: (random: Random) => Transaction) => {
    const random = new Random(label);
    return Array.from({ length: 200 }, () => create(random)).map(tx => outcome(() => ({ hash: sign(tx).hash })));
  };
  const seeds = [
    secp256k1Seed(keys.bytes(16)),
    ed25519Seed(keys.bytes(15)),
    ed25519Seed(keys.bytes(17)),
    ISSUER,
    SEED.slice(0, -1),
    's',
    `${SEED}l`,
  ];

  return {
    accounts: Array.from({ length: 40 }, () => {
      const { publicKey, address: account, sign: signMessage } = library.wallet(ed25519Seed(keys.bytes(16)));
      return { publicKey, account, signatures: [32, 0, 100].map(length => signMessage(keys.hex(length))) };
    }),
    signer,
    seedTypes: seeds.map(seed => {
      try {
        return library.seedType(seed);
      } catch {
        return 'refused';
      }
    }),
    named: Object.fromEntries(namedTransactions.map(([name, tx]) => [name, outcome(() => sign(tx))])),
    random: signRandom('random', randomTransaction),
    broken: signRandom('broken', brokenTransaction),
  };
}
