// RPC calls run against canned responses, recording what each library sends and returns.
import { Buffer } from 'node:buffer';

const KEY = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const OTHER = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const SIGNATURE = '5'.repeat(87);
const context = { slot: 7, apiVersion: '2.0.0' };

export type RpcKey = { toBase58(): string; toBytes(): Uint8Array };
export type RpcConnection = {
  getBalance(key: never): Promise<unknown>;
  getTokenAccountBalance(key: never): Promise<unknown>;
  getAccountInfo(key: never): Promise<unknown>;
  getMultipleAccountsInfo(keys: never[]): Promise<unknown>;
  getLatestBlockhash(config?: 'finalized' | { commitment?: 'processed'; minContextSlot?: number }): Promise<unknown>;
  getTransaction(
    signature: string,
    config: { commitment?: 'confirmed'; maxSupportedTransactionVersion: number },
  ): Promise<unknown>;
  simulateTransaction(transaction: never): Promise<unknown>;
  sendRawTransaction(bytes: Uint8Array, options?: object): Promise<unknown>;
};

export type RpcLibrary = {
  connect(config: 'confirmed' | undefined, fetch: typeof globalThis.fetch): RpcConnection;
  call(connection: RpcConnection, method: keyof RpcConnection, args: unknown[]): Promise<unknown>;
  key(value: string): RpcKey;
  transaction(): unknown;
};

const account = (data: Uint8Array) => ({
  data: [Buffer.from(data).toString('base64'), 'base64'],
  executable: false,
  lamports: 2_039_280,
  owner: KEY,
  rentEpoch: 0,
  space: data.length,
});

const tokenAmount = { amount: '1500000', decimals: 6, uiAmount: 1.5, uiAmountString: '1.5' };
const instruction = { programIdIndex: 1, accounts: [0], data: '3Bxs4h', stackHeight: null };
const meta = {
  err: null,
  fee: 5000,
  innerInstructions: [{ index: 0, instructions: [instruction] }],
  preBalances: [10, 1],
  postBalances: [5, 1],
  logMessages: ['Program log: hi'],
  preTokenBalances: [{ accountIndex: 0, mint: KEY, owner: OTHER, programId: KEY, uiTokenAmount: tokenAmount }],
  postTokenBalances: [],
  rewards: [],
  status: { Ok: null },
  computeUnitsConsumed: 1234,
};
const message = {
  accountKeys: [OTHER, KEY],
  header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 1 },
  instructions: [instruction],
  recentBlockhash: KEY,
};
const legacyTransaction = {
  slot: 9,
  blockTime: 1_700_000_000,
  meta,
  transaction: { message, signatures: [SIGNATURE] },
  version: 'legacy',
};
const v0Transaction = {
  ...legacyTransaction,
  version: 0,
  meta: { ...meta, err: { InstructionError: [0, { Custom: 1 }] }, loadedAddresses: { writable: [KEY], readonly: [] } },
  transaction: {
    message: { ...message, addressTableLookups: [{ accountKey: OTHER, writableIndexes: [3], readonlyIndexes: [] }] },
    signatures: [SIGNATURE],
  },
};

type Scenario = {
  name: string;
  method: keyof RpcConnection;
  args: (library: RpcLibrary) => unknown[];
  commitment?: 'confirmed';
  reply: { result: unknown } | { error: object } | { status: number; text: string };
};

const failure = { error: { code: -32602, message: 'Invalid param: could not find account', data: { hint: 1 } } };
const key = (library: RpcLibrary) => [library.key(KEY)];
const keys = (library: RpcLibrary) => [[library.key(KEY), library.key(OTHER)]];
const unsigned = (library: RpcLibrary) => [library.transaction()];
const signature = (config: object) => () => [SIGNATURE, config];
const bytes = Uint8Array.from([1, 2, 3, 250]);
const raw = (options?: object) => () => (options ? [bytes, options] : [bytes]);
const rejected = {
  error: {
    code: -32002,
    message: 'Transaction simulation failed: Blockhash not found',
    data: { err: 'BlockhashNotFound', logs: ['one', 'two'] },
  },
};

export const SCENARIOS: Scenario[] = [
  { name: 'balance', method: 'getBalance', args: key, reply: { result: { context, value: 42 } } },
  {
    name: 'balance with commitment',
    method: 'getBalance',
    args: key,
    commitment: 'confirmed',
    reply: { result: { context, value: 0 } },
  },
  { name: 'balance error', method: 'getBalance', args: key, reply: failure },
  { name: 'balance http error', method: 'getBalance', args: key, reply: { status: 503, text: 'busy' } },
  {
    name: 'token balance',
    method: 'getTokenAccountBalance',
    args: key,
    commitment: 'confirmed',
    reply: { result: { context, value: tokenAmount } },
  },
  { name: 'token balance error', method: 'getTokenAccountBalance', args: key, reply: failure },
  {
    name: 'account',
    method: 'getAccountInfo',
    args: key,
    commitment: 'confirmed',
    reply: { result: { context, value: account(bytes) } },
  },
  { name: 'missing account', method: 'getAccountInfo', args: key, reply: { result: { context, value: null } } },
  { name: 'account error', method: 'getAccountInfo', args: key, reply: failure },
  {
    name: 'accounts',
    method: 'getMultipleAccountsInfo',
    args: keys,
    reply: { result: { context, value: [null, account(bytes)] } },
  },
  { name: 'accounts error', method: 'getMultipleAccountsInfo', args: keys, commitment: 'confirmed', reply: failure },
  {
    name: 'blockhash',
    method: 'getLatestBlockhash',
    args: () => [],
    reply: { result: { context, value: { blockhash: KEY, lastValidBlockHeight: 99 } } },
  },
  {
    name: 'blockhash with commitment',
    method: 'getLatestBlockhash',
    args: () => ['finalized'],
    commitment: 'confirmed',
    reply: { result: { context, value: { blockhash: KEY, lastValidBlockHeight: 99 } } },
  },
  {
    name: 'blockhash with config',
    method: 'getLatestBlockhash',
    args: () => [{ commitment: 'processed', minContextSlot: 4 }],
    reply: { result: { context, value: { blockhash: KEY, lastValidBlockHeight: 99 } } },
  },
  { name: 'blockhash error', method: 'getLatestBlockhash', args: () => [], reply: failure },
  {
    name: 'legacy transaction',
    method: 'getTransaction',
    args: signature({ maxSupportedTransactionVersion: 0 }),
    commitment: 'confirmed',
    reply: { result: legacyTransaction },
  },
  {
    name: 'v0 transaction',
    method: 'getTransaction',
    args: signature({ commitment: 'confirmed', maxSupportedTransactionVersion: 0 }),
    reply: { result: v0Transaction },
  },
  {
    name: 'transaction without meta',
    method: 'getTransaction',
    args: signature({ maxSupportedTransactionVersion: 0 }),
    reply: { result: { ...legacyTransaction, meta: null, blockTime: null } },
  },
  {
    name: 'missing transaction',
    method: 'getTransaction',
    args: signature({ maxSupportedTransactionVersion: 0 }),
    reply: { result: null },
  },
  {
    name: 'transaction error',
    method: 'getTransaction',
    args: signature({ maxSupportedTransactionVersion: 0 }),
    reply: failure,
  },
  {
    name: 'simulation',
    method: 'simulateTransaction',
    args: unsigned,
    commitment: 'confirmed',
    reply: {
      result: {
        context,
        value: {
          err: null,
          logs: ['ok'],
          accounts: null,
          unitsConsumed: 150,
          returnData: null,
          innerInstructions: null,
        },
      },
    },
  },
  {
    name: 'failed simulation',
    method: 'simulateTransaction',
    args: unsigned,
    reply: { result: { context, value: { err: { InstructionError: [0, 'Custom'] }, logs: null, accounts: null } } },
  },
  { name: 'simulation error', method: 'simulateTransaction', args: unsigned, reply: failure },
  { name: 'send', method: 'sendRawTransaction', args: raw(), reply: { result: SIGNATURE } },
  {
    name: 'send with commitment',
    method: 'sendRawTransaction',
    args: raw(),
    commitment: 'confirmed',
    reply: { result: SIGNATURE },
  },
  {
    name: 'send with options',
    method: 'sendRawTransaction',
    args: raw({ preflightCommitment: 'processed', maxRetries: 0, minContextSlot: 5 }),
    reply: { result: SIGNATURE },
  },
  {
    name: 'send without preflight',
    method: 'sendRawTransaction',
    args: raw({ skipPreflight: true }),
    commitment: 'confirmed',
    reply: { result: SIGNATURE },
  },
  {
    name: 'send with preflight',
    method: 'sendRawTransaction',
    args: raw({ skipPreflight: false }),
    commitment: 'confirmed',
    reply: { result: SIGNATURE },
  },
  { name: 'rejected in preflight', method: 'sendRawTransaction', args: raw(), reply: rejected },
  {
    name: 'rejected without preflight',
    method: 'sendRawTransaction',
    args: raw({ skipPreflight: true }),
    reply: rejected,
  },
  { name: 'rejected without logs', method: 'sendRawTransaction', args: raw(), reply: failure },
];

type Request = { method: string; params: unknown };

/** JSON form, so two libraries' objects compare by content; leaves out web3.js's private program-id cache. */
const plain = (value: unknown): unknown =>
  value === undefined
    ? 'undefined'
    : JSON.parse(JSON.stringify(value, (name, field) => (name === 'indexToProgramIds' ? undefined : field)));

export async function runRpcScenario(library: RpcLibrary, { method, args, commitment, reply }: Scenario) {
  const requests: Request[] = [];
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    const request: Request & { id: unknown; jsonrpc: unknown } = JSON.parse(String(init?.body));
    requests.push({ method: request.method, params: request.params });
    if ('status' in reply) return new Response(reply.text, { status: reply.status, statusText: 'Unavailable' });
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: request.id, ...reply }));
  };
  const connection = library.connect(commitment, fetch);
  try {
    return { requests, result: plain(await library.call(connection, method, args(library))) };
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const code = 'code' in error ? error.code : undefined;
    const data = 'data' in error ? error.data : undefined;
    const logs = 'logs' in error ? error.logs : undefined;
    return { requests, error: plain({ message: error.message, code, data, logs }) };
  }
}
