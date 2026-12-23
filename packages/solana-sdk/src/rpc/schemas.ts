import { Buffer } from 'buffer';
import { decodeBase58 } from '../core/bytes.js';
import { Message, type MessageHeader, MessageV0 } from '../core/message.js';
import { PublicKey } from '../core/public-key.js';
import {
  type Guard,
  isArrayOf,
  isBoolean,
  isEither,
  isLiteral,
  isNullable,
  isNumber,
  isObjectOf,
  isOptional,
  isString,
} from './guards.js';
import type {
  AccountInfo,
  BlockhashWithExpiryBlockHeight,
  SimulatedTransaction,
  TokenAmount,
  TransactionError,
  TransactionMeta,
  TransactionResponse,
} from './types.js';

// Marked pure, nested calls wrapped in one function, so bundlers can drop the guards an app doesn't use.
const isTransactionError: Guard<TransactionError | null> = /* @__PURE__ */ (() =>
  isNullable(isEither(isObjectOf<object>({}), isString)))();

export const isTokenAmount = /* @__PURE__ */ (() =>
  isObjectOf<TokenAmount>({
    amount: isString,
    uiAmount: isNullable(isNumber),
    decimals: isNumber,
    uiAmountString: isOptional(isString),
  }))();

export const isLatestBlockhash = /* @__PURE__ */ isObjectOf<BlockhashWithExpiryBlockHeight>({
  blockhash: isString,
  lastValidBlockHeight: isNumber,
});

const isBase64Data = (value: unknown): value is [string, 'base64'] =>
  Array.isArray(value) && value.length === 2 && isString(value[0]) && value[1] === 'base64';

type AccountInfoJson = Omit<AccountInfo, 'owner' | 'data'> & { owner: string; data: [string, 'base64'] };

export const isAccountInfo = /* @__PURE__ */ (() =>
  isObjectOf<AccountInfoJson>({
    executable: isBoolean,
    owner: isString,
    lamports: isNumber,
    data: isBase64Data,
    rentEpoch: isOptional(isNumber),
  }))();

export const toAccountInfo = (json: AccountInfoJson): AccountInfo => ({
  ...json,
  owner: new PublicKey(json.owner),
  data: Buffer.from(json.data[0], 'base64'),
});

export type SignatureStatus = {
  err: TransactionError | null;
  confirmationStatus?: 'processed' | 'confirmed' | 'finalized';
};

export const isSignatureStatus = /* @__PURE__ */ (() =>
  isObjectOf<SignatureStatus>({
    err: isTransactionError,
    confirmationStatus: isOptional(isLiteral('processed', 'confirmed', 'finalized')),
  }))();

export const isSimulatedTransaction = /* @__PURE__ */ (() =>
  isObjectOf<SimulatedTransaction>({
    err: isTransactionError,
    logs: isNullable(isArrayOf(isString)),
    unitsConsumed: isOptional(isNumber),
  }))();

type AddressTableLookupJson = { accountKey: string; writableIndexes: number[]; readonlyIndexes: number[] };

type MessageJson = {
  accountKeys: string[];
  header: MessageHeader;
  instructions: { programIdIndex: number; accounts: number[]; data: string }[];
  recentBlockhash: string;
  addressTableLookups?: AddressTableLookupJson[];
};

type TransactionMetaJson = Omit<TransactionMeta, 'loadedAddresses'> & {
  loadedAddresses?: { writable: string[]; readonly: string[] };
};

type TransactionResponseJson = Omit<TransactionResponse, 'transaction' | 'meta'> & {
  transaction: { message: MessageJson; signatures: string[] };
  meta: TransactionMetaJson | null;
};

const isCompiledInstruction = /* @__PURE__ */ (() =>
  isObjectOf<MessageJson['instructions'][number]>({
    programIdIndex: isNumber,
    accounts: isArrayOf(isNumber),
    data: isString,
  }))();

const isMessage = /* @__PURE__ */ (() =>
  isObjectOf<MessageJson>({
    accountKeys: isArrayOf(isString),
    header: isObjectOf<MessageHeader>({
      numRequiredSignatures: isNumber,
      numReadonlySignedAccounts: isNumber,
      numReadonlyUnsignedAccounts: isNumber,
    }),
    instructions: isArrayOf(isCompiledInstruction),
    recentBlockhash: isString,
    addressTableLookups: isOptional(
      isArrayOf(
        isObjectOf<AddressTableLookupJson>({
          accountKey: isString,
          writableIndexes: isArrayOf(isNumber),
          readonlyIndexes: isArrayOf(isNumber),
        }),
      ),
    ),
  }))();

type TokenBalance = NonNullable<TransactionMeta['preTokenBalances']>[number];

const isTokenBalances = /* @__PURE__ */ (() =>
  isOptional(
    isNullable(
      isArrayOf(
        isObjectOf<TokenBalance>({
          accountIndex: isNumber,
          mint: isString,
          owner: isOptional(isString),
          programId: isOptional(isString),
          uiTokenAmount: isTokenAmount,
        }),
      ),
    ),
  ))();

type InnerInstruction = NonNullable<TransactionMeta['innerInstructions']>[number];

const isTransactionMeta = /* @__PURE__ */ (() =>
  isObjectOf<TransactionMetaJson>({
    err: isTransactionError,
    fee: isNumber,
    innerInstructions: isOptional(
      isNullable(
        isArrayOf(isObjectOf<InnerInstruction>({ index: isNumber, instructions: isArrayOf(isCompiledInstruction) })),
      ),
    ),
    preBalances: isArrayOf(isNumber),
    postBalances: isArrayOf(isNumber),
    logMessages: isOptional(isNullable(isArrayOf(isString))),
    preTokenBalances: isTokenBalances,
    postTokenBalances: isTokenBalances,
    loadedAddresses: isOptional(
      isObjectOf<{ writable: string[]; readonly: string[] }>({
        writable: isArrayOf(isString),
        readonly: isArrayOf(isString),
      }),
    ),
    computeUnitsConsumed: isOptional(isNumber),
  }))();

export const isTransactionResponse = /* @__PURE__ */ (() =>
  isObjectOf<TransactionResponseJson>({
    slot: isNumber,
    transaction: isObjectOf<TransactionResponseJson['transaction']>({
      message: isMessage,
      signatures: isArrayOf(isString),
    }),
    meta: isNullable(isTransactionMeta),
    blockTime: isOptional(isNullable(isNumber)),
    version: isOptional(isLiteral('legacy', 0)),
  }))();

const toKeys = (addresses: string[]): PublicKey[] => addresses.map(address => new PublicKey(address));

function toMessage(json: MessageJson, version: TransactionResponse['version']): Message | MessageV0 {
  if (version !== 0) return new Message(json);
  return new MessageV0({
    header: json.header,
    staticAccountKeys: toKeys(json.accountKeys),
    recentBlockhash: json.recentBlockhash,
    compiledInstructions: json.instructions.map(({ programIdIndex, accounts, data }) => ({
      programIdIndex,
      accountKeyIndexes: accounts,
      data: Buffer.from(decodeBase58(data)),
    })),
    addressTableLookups: (json.addressTableLookups ?? []).map(lookup => ({
      ...lookup,
      accountKey: new PublicKey(lookup.accountKey),
    })),
  });
}

function toMeta({ loadedAddresses, ...meta }: TransactionMetaJson): TransactionMeta {
  if (!loadedAddresses) return meta;
  const { writable, readonly } = loadedAddresses;
  return { ...meta, loadedAddresses: { writable: toKeys(writable), readonly: toKeys(readonly) } };
}

export const toTransactionResponse = (json: TransactionResponseJson): TransactionResponse => ({
  ...json,
  meta: json.meta && toMeta(json.meta),
  transaction: { ...json.transaction, message: toMessage(json.transaction.message, json.version) },
});
