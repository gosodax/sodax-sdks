import { Buffer } from 'buffer';
import { assertLength, ByteReader, concatBytes, decodeBase58, encodeBase58, encodeLength } from './bytes.js';
import type { TransactionInstruction } from './instruction.js';
import { PublicKey, type PublicKeyLike } from './public-key.js';

const PACKET_DATA_SIZE = 1232; // IPv6 MTU of 1280 bytes, less its headers
const LEGACY_MESSAGE_BUFFER_SIZE = 2048;
const VERSION_PREFIX_MASK = 0x7f;
const VERSION_0_PREFIX = 0x80;
const MAX_STATIC_ACCOUNT_KEYS = 256;
const KEY_LENGTH = 32;

export type MessageHeader = {
  numRequiredSignatures: number;
  numReadonlySignedAccounts: number;
  numReadonlyUnsignedAccounts: number;
};

export type MessageCompiledInstruction = {
  programIdIndex: number;
  accountKeyIndexes: number[];
  data: Uint8Array;
};

export type MessageAddressTableLookup = {
  accountKey: PublicKey;
  writableIndexes: number[];
  readonlyIndexes: number[];
};

export type LoadedAddresses = {
  writable: PublicKey[];
  readonly: PublicKey[];
};

type AddressLookupTable = { key: PublicKeyLike; state: { addresses: PublicKey[] } };

type AccountKeysArgs =
  | { accountKeysFromLookups?: LoadedAddresses | null }
  | { addressLookupTableAccounts?: AddressLookupTable[] | null };

/** Account keys of a message in index order: static keys, then writable and read-only looked-up keys. */
export class MessageAccountKeys {
  constructor(
    public staticAccountKeys: PublicKey[],
    public accountKeysFromLookups?: LoadedAddresses,
  ) {}

  keySegments(): PublicKey[][] {
    const { writable = [], readonly = [] } = this.accountKeysFromLookups ?? {};
    return this.accountKeysFromLookups ? [this.staticAccountKeys, writable, readonly] : [this.staticAccountKeys];
  }

  get(index: number): PublicKey | undefined {
    return this.keySegments().flat()[index];
  }

  get length(): number {
    return this.keySegments().flat().length;
  }
}

function writableStaticKey(index: number, header: MessageHeader, staticKeyCount: number): boolean {
  const { numRequiredSignatures, numReadonlySignedAccounts, numReadonlyUnsignedAccounts } = header;
  return index < numRequiredSignatures
    ? index < numRequiredSignatures - numReadonlySignedAccounts
    : index < staticKeyCount - numReadonlyUnsignedAccounts;
}

const headerBytes = (header: MessageHeader): number[] => [
  header.numRequiredSignatures,
  header.numReadonlySignedAccounts,
  header.numReadonlyUnsignedAccounts,
];

const readHeader = (reader: ByteReader): MessageHeader => ({
  numRequiredSignatures: reader.u8(),
  numReadonlySignedAccounts: reader.u8(),
  numReadonlyUnsignedAccounts: reader.u8(),
});

const readKey = (reader: ByteReader): PublicKey => new PublicKey(reader.take(KEY_LENGTH));

const readInstruction = (reader: ByteReader): MessageCompiledInstruction => ({
  programIdIndex: reader.u8(),
  accountKeyIndexes: [...reader.take(reader.length())],
  data: reader.take(reader.length()),
});

const lengthPrefixed = (bytes: ArrayLike<number>): ArrayLike<number>[] => [encodeLength(bytes.length), bytes];

const blockhashBytes = (blockhash: string): Uint8Array =>
  assertLength(decodeBase58(blockhash), KEY_LENGTH, 'recentBlockhash');

/** The body both message versions share: header, static keys, blockhash and instructions. */
const bodyParts = (message: {
  header: MessageHeader;
  staticAccountKeys: PublicKey[];
  recentBlockhash: string;
  compiledInstructions: MessageCompiledInstruction[];
}): ArrayLike<number>[] => [
  headerBytes(message.header),
  encodeLength(message.staticAccountKeys.length),
  ...message.staticAccountKeys.map(key => key.toBytes()),
  blockhashBytes(message.recentBlockhash),
  encodeLength(message.compiledInstructions.length),
  ...message.compiledInstructions.flatMap(({ programIdIndex, accountKeyIndexes, data }) => [
    [programIdIndex],
    ...lengthPrefixed(accountKeyIndexes),
    ...lengthPrefixed(data),
  ]),
];

type LegacyCompiledInstruction = {
  programIdIndex: number;
  accounts: number[];
  /** Base58, as the RPC returns it. */
  data: string;
};

type LegacyMessageArgs = {
  header: MessageHeader;
  accountKeys: (string | PublicKey)[];
  recentBlockhash: string;
  instructions: LegacyCompiledInstruction[];
};

/** A legacy (unversioned) message. */
export class Message {
  header: MessageHeader;
  accountKeys: PublicKey[];
  recentBlockhash: string;
  instructions: LegacyCompiledInstruction[];

  constructor(args: LegacyMessageArgs) {
    this.header = args.header;
    this.accountKeys = args.accountKeys.map(key => new PublicKey(key));
    this.recentBlockhash = args.recentBlockhash;
    this.instructions = args.instructions;
  }

  get version(): 'legacy' {
    return 'legacy';
  }

  get staticAccountKeys(): PublicKey[] {
    return this.accountKeys;
  }

  get compiledInstructions(): MessageCompiledInstruction[] {
    return this.instructions.map(({ programIdIndex, accounts, data }) => ({
      programIdIndex,
      accountKeyIndexes: accounts,
      data: Buffer.from(decodeBase58(data)),
    }));
  }

  get addressTableLookups(): MessageAddressTableLookup[] {
    return [];
  }

  getAccountKeys(): MessageAccountKeys {
    return new MessageAccountKeys(this.staticAccountKeys);
  }

  isAccountSigner(index: number): boolean {
    return index < this.header.numRequiredSignatures;
  }

  isAccountWritable(index: number): boolean {
    return writableStaticKey(index, this.header, this.accountKeys.length);
  }

  isProgramId(index: number): boolean {
    return this.instructions.some(instruction => instruction.programIdIndex === index);
  }

  programIds(): PublicKey[] {
    const indexes = new Set(this.instructions.map(instruction => instruction.programIdIndex));
    return [...indexes].flatMap(index => this.accountKeys[index] ?? []);
  }

  nonProgramIds(): PublicKey[] {
    return this.accountKeys.filter((_, index) => !this.isProgramId(index));
  }

  serialize(): Buffer {
    return Buffer.from(concatBytes(bodyParts(this), LEGACY_MESSAGE_BUFFER_SIZE));
  }

  static from(bytes: Uint8Array): Message {
    const reader = new ByteReader(bytes);
    return new Message({
      header: readHeader(reader),
      accountKeys: reader.list(() => readKey(reader)),
      recentBlockhash: encodeBase58(reader.take(KEY_LENGTH)),
      instructions: reader.list(() => {
        const { programIdIndex, accountKeyIndexes, data } = readInstruction(reader);
        return { programIdIndex, accounts: accountKeyIndexes, data: encodeBase58(data) };
      }),
    });
  }
}

type MessageV0Args = {
  header: MessageHeader;
  staticAccountKeys: PublicKey[];
  recentBlockhash: string;
  compiledInstructions: MessageCompiledInstruction[];
  addressTableLookups: MessageAddressTableLookup[];
};

export class MessageV0 {
  header: MessageHeader;
  staticAccountKeys: PublicKey[];
  recentBlockhash: string;
  compiledInstructions: MessageCompiledInstruction[];
  addressTableLookups: MessageAddressTableLookup[];

  constructor(args: MessageV0Args) {
    this.header = args.header;
    this.staticAccountKeys = args.staticAccountKeys;
    this.recentBlockhash = args.recentBlockhash;
    this.compiledInstructions = args.compiledInstructions;
    this.addressTableLookups = args.addressTableLookups;
  }

  get version(): 0 {
    return 0;
  }

  get numAccountKeysFromLookups(): number {
    return this.addressTableLookups.reduce(
      (count, lookup) => count + lookup.readonlyIndexes.length + lookup.writableIndexes.length,
      0,
    );
  }

  getAccountKeys(args: AccountKeysArgs = {}): MessageAccountKeys {
    if ('accountKeysFromLookups' in args && args.accountKeysFromLookups) {
      const { writable, readonly } = args.accountKeysFromLookups;
      if (this.numAccountKeysFromLookups !== writable.length + readonly.length) {
        throw new Error('Failed to get account keys because of a mismatch in the number of account keys from lookups');
      }
      return new MessageAccountKeys(this.staticAccountKeys, args.accountKeysFromLookups);
    }
    if ('addressLookupTableAccounts' in args && args.addressLookupTableAccounts) {
      return new MessageAccountKeys(
        this.staticAccountKeys,
        this.resolveAddressTableLookups(args.addressLookupTableAccounts),
      );
    }
    if (this.addressTableLookups.length > 0) {
      throw new Error('Failed to get account keys because address table lookups were not resolved');
    }
    return new MessageAccountKeys(this.staticAccountKeys);
  }

  isAccountSigner(index: number): boolean {
    return index < this.header.numRequiredSignatures;
  }

  isAccountWritable(index: number): boolean {
    const lookupIndex = index - this.staticAccountKeys.length;
    if (lookupIndex < 0) return writableStaticKey(index, this.header, this.staticAccountKeys.length);
    const writableLookups = this.addressTableLookups.reduce(
      (count, lookup) => count + lookup.writableIndexes.length,
      0,
    );
    return lookupIndex < writableLookups;
  }

  resolveAddressTableLookups(tables: AddressLookupTable[]): LoadedAddresses {
    const loaded: LoadedAddresses = { writable: [], readonly: [] };
    for (const { accountKey, writableIndexes, readonlyIndexes } of this.addressTableLookups) {
      const table = tables.find(({ key }) => accountKey.equals(key));
      if (!table) {
        throw new Error(`Failed to find address lookup table account for table key ${accountKey.toBase58()}`);
      }
      const resolve = (index: number): PublicKey => {
        const address = table.state.addresses[index];
        if (!address) {
          throw new Error(`Failed to find address for index ${index} in address lookup table ${accountKey.toBase58()}`);
        }
        return address;
      };
      loaded.writable.push(...writableIndexes.map(resolve));
      loaded.readonly.push(...readonlyIndexes.map(resolve));
    }
    return loaded;
  }

  serialize(): Uint8Array {
    const lookups = this.addressTableLookups.flatMap(({ accountKey, writableIndexes, readonlyIndexes }) => [
      accountKey.toBytes(),
      ...lengthPrefixed(writableIndexes),
      ...lengthPrefixed(readonlyIndexes),
    ]);
    return concatBytes(
      [[VERSION_0_PREFIX], ...bodyParts(this), encodeLength(this.addressTableLookups.length), ...lookups],
      PACKET_DATA_SIZE,
    );
  }

  static deserialize(bytes: Uint8Array): MessageV0 {
    const reader = new ByteReader(bytes);
    reader.u8();
    return new MessageV0({
      header: readHeader(reader),
      staticAccountKeys: reader.list(() => readKey(reader)),
      recentBlockhash: encodeBase58(reader.take(KEY_LENGTH)),
      compiledInstructions: reader.list(() => readInstruction(reader)),
      addressTableLookups: reader.list(() => ({
        accountKey: readKey(reader),
        writableIndexes: [...reader.take(reader.length())],
        readonlyIndexes: [...reader.take(reader.length())],
      })),
    });
  }
}

export type VersionedMessage = Message | MessageV0;

export function deserializeMessage(bytes: Uint8Array): VersionedMessage {
  const prefix = new ByteReader(bytes).u8();
  const version = prefix & VERSION_PREFIX_MASK;
  if (version === prefix) return Message.from(bytes);
  if (version === 0) return MessageV0.deserialize(bytes);
  throw new Error(`Transaction message version ${version} deserialization is not supported`);
}

export type TransactionMessageArgs = {
  payerKey: PublicKeyLike;
  instructions: TransactionInstruction[];
  recentBlockhash: string;
};

type KeyMeta = { key: PublicKey; isSigner: boolean; isWritable: boolean };

/** Merges the signer and writable flags of every use of an account; the fee payer comes first. */
function collectKeys({ payerKey, instructions }: TransactionMessageArgs): KeyMeta[] {
  const metas = new Map<string, KeyMeta>();
  const add = (key: PublicKeyLike, isSigner: boolean, isWritable: boolean): void => {
    const address = key.toBase58();
    const meta = metas.get(address) ?? { key: new PublicKey(address), isSigner: false, isWritable: false };
    metas.set(address, { ...meta, isSigner: meta.isSigner || isSigner, isWritable: meta.isWritable || isWritable });
  };

  add(payerKey, true, true);
  for (const { programId, keys } of instructions) {
    add(programId, false, false);
    for (const { pubkey, isSigner, isWritable } of keys) add(pubkey, isSigner, isWritable);
  }
  return [...metas.values()];
}

export class TransactionMessage {
  payerKey: PublicKeyLike;
  instructions: TransactionInstruction[];
  recentBlockhash: string;

  constructor(args: TransactionMessageArgs) {
    this.payerKey = args.payerKey;
    this.instructions = args.instructions;
    this.recentBlockhash = args.recentBlockhash;
  }

  compileToV0Message(): MessageV0 {
    const metas = collectKeys(this);
    if (metas.length > MAX_STATIC_ACCOUNT_KEYS) throw new Error('Max static account keys length exceeded');

    const group = (isSigner: boolean, isWritable: boolean): PublicKey[] =>
      metas.filter(meta => meta.isSigner === isSigner && meta.isWritable === isWritable).map(meta => meta.key);
    const writableSigners = group(true, true);
    const readonlySigners = group(true, false);
    const readonlyNonSigners = group(false, false);
    const staticAccountKeys = [...writableSigners, ...readonlySigners, ...group(false, true), ...readonlyNonSigners];

    const indexByAddress = new Map(staticAccountKeys.map((key, index) => [key.toBase58(), index]));
    const indexOf = (key: PublicKey): number => {
      const index = indexByAddress.get(key.toBase58());
      if (index === undefined) {
        throw new Error('Encountered an unknown instruction account key during compilation');
      }
      return index;
    };

    return new MessageV0({
      header: {
        numRequiredSignatures: writableSigners.length + readonlySigners.length,
        numReadonlySignedAccounts: readonlySigners.length,
        numReadonlyUnsignedAccounts: readonlyNonSigners.length,
      },
      staticAccountKeys,
      recentBlockhash: this.recentBlockhash,
      compiledInstructions: this.instructions.map(({ programId, keys, data }) => ({
        programIdIndex: indexOf(programId),
        accountKeyIndexes: keys.map(({ pubkey }) => indexOf(pubkey)),
        data,
      })),
      addressTableLookups: [],
    });
  }
}
