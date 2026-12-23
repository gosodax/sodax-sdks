import { isAddress } from './address.js';
import { isAmount, isIssuedAmount } from './amount.js';
import { isFilledArray, isNumber, isRecord, isString } from './guards.js';
import { isTransactionType } from './serialize.js';

type Transaction = Record<string, unknown>;
type Check = (value: unknown) => boolean;

const PARTIAL_PAYMENT = 0x00020000;
const INNER_BATCH_TRANSACTION = 0x40000000;
const MAX_CREDENTIALS = 8;
const MEMO_FIELDS = ['MemoFormat', 'MemoData', 'MemoType'];

class ValidationError extends Error {
  override readonly name = 'ValidationError';
}

const isHexString = (value: unknown): value is string => isString(value) && /^[A-F0-9]+$/i.test(value);

const isMemo: Check = value =>
  isRecord(value) &&
  isRecord(value.Memo) &&
  Object.keys(value.Memo).length > 0 &&
  Object.entries(value.Memo).every(([name, data]) => MEMO_FIELDS.includes(name) && (data == null || isHexString(data)));

const isPathStep: Check = value => {
  if (!isRecord(value)) return false;
  const fields = [value.account, value.currency, value.issuer].filter(field => field !== undefined);
  return fields.length > 0 && fields.every(isString);
};

const isPath: Check = value => isFilledArray(value) && value.every(isPathStep);

const isDomainId: Check = value => isHexString(value) && value.length === 64;

const COMMON_FIELDS: [name: string, check: Check][] = [
  ['Fee', isString],
  ['Sequence', isNumber],
  ['AccountTxnID', isString],
  ['LastLedgerSequence', isNumber],
  ['SourceTag', isNumber],
  ['TicketSequence', isNumber],
  ['NetworkID', isNumber],
  ['Delegate', isAddress],
  ['Flags', isNumber],
];

function checkRequired(tx: Transaction, name: string, check: Check): void {
  if (tx[name] == null) throw new ValidationError(`${tx.TransactionType}: missing field ${name}`);
  checkOptional(tx, name, check);
}

function checkOptional(tx: Transaction, name: string, check: Check, label = String(tx.TransactionType)): void {
  if (tx[name] !== undefined && !check(tx[name])) throw new ValidationError(`${label}: invalid field ${name}`);
}

function checkCurrencies(tx: Transaction): void {
  for (const value of Object.values(tx)) {
    if (isIssuedAmount(value) && value.currency.toUpperCase() === 'XRP') {
      throw new ValidationError(
        `Cannot have an issued currency with a similar standard code to XRP (received '${value.currency}'). XRP is not an issued currency.`,
      );
    }
  }
}

function checkCredentials(credentials: unknown): void {
  if (credentials === undefined) return;
  if (!Array.isArray(credentials)) throw new ValidationError('Payment: Credentials must be an array');
  if (credentials.length > MAX_CREDENTIALS) {
    throw new ValidationError(`Payment: Credentials length cannot exceed ${MAX_CREDENTIALS} elements`);
  }
  if (credentials.length === 0) throw new ValidationError('Payment: Credentials cannot be an empty array');
  if (!credentials.every(isString)) throw new ValidationError('Payment: Invalid Credentials ID list format');
  if (new Set(credentials).size !== credentials.length) {
    throw new ValidationError('Payment: Credentials cannot contain duplicate elements');
  }
}

function validatePayment(tx: Transaction): void {
  if (tx.Amount === undefined) throw new ValidationError('PaymentTransaction: missing field Amount');
  if (!isAmount(tx.Amount)) throw new ValidationError('PaymentTransaction: invalid Amount');
  checkRequired(tx, 'Destination', isAddress);
  checkOptional(tx, 'DestinationTag', isNumber);
  checkCredentials(tx.CredentialIDs);
  if (tx.InvoiceID !== undefined && !isString(tx.InvoiceID)) {
    throw new ValidationError('PaymentTransaction: InvoiceID must be a string');
  }
  checkOptional(tx, 'DomainID', isDomainId, 'PaymentTransaction');
  if (tx.Paths !== undefined && !(isFilledArray(tx.Paths) && tx.Paths.every(isPath))) {
    throw new ValidationError('PaymentTransaction: invalid Paths');
  }
  if (tx.SendMax !== undefined && !isAmount(tx.SendMax)) {
    throw new ValidationError('PaymentTransaction: invalid SendMax');
  }
  if (tx.DeliverMin === undefined) return;
  if (!(Number(tx.Flags) & PARTIAL_PAYMENT)) {
    throw new ValidationError('PaymentTransaction: tfPartialPayment flag required with DeliverMin');
  }
  if (!isAmount(tx.DeliverMin)) throw new ValidationError('PaymentTransaction: invalid DeliverMin');
}

function validateTrustSet(tx: Transaction): void {
  if (tx.LimitAmount === undefined) throw new ValidationError('TrustSet: missing field LimitAmount');
  if (!isAmount(tx.LimitAmount)) throw new ValidationError('TrustSet: invalid LimitAmount');
  for (const name of ['QualityIn', 'QualityOut']) {
    if (tx[name] !== undefined && !isNumber(tx[name])) throw new ValidationError(`TrustSet: ${name} must be a number`);
  }
}

/** Refuses what `xrpl` refuses to sign, with the same messages. Takes a transaction without null fields. */
export function validate(tx: Transaction): void {
  if (tx.TxnSignature || tx.Signers) {
    throw new ValidationError('txJSON must not contain "TxnSignature" or "Signers" properties');
  }
  if (!isTransactionType(tx.TransactionType)) {
    throw new ValidationError(`Invalid field TransactionType: ${tx.TransactionType}`);
  }
  checkRequired(tx, 'Account', isString);
  if (tx.Memos !== undefined && !(Array.isArray(tx.Memos) && tx.Memos.every(isMemo))) {
    throw new ValidationError('BaseTransaction: invalid Memos');
  }
  for (const [name, check] of COMMON_FIELDS) checkOptional(tx, name, check);
  if (tx.Delegate !== undefined && tx.Delegate === tx.Account) {
    throw new ValidationError('BaseTransaction: Account and Delegate addresses cannot be the same');
  }
  checkCurrencies(tx);
  if (tx.TransactionType === 'Payment') validatePayment(tx);
  else validateTrustSet(tx);
  if (Number(tx.Flags) & INNER_BATCH_TRANSACTION) {
    throw new ValidationError('Cannot sign a Batch inner transaction.');
  }
}
