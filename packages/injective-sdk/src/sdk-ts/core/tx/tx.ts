import { keccak_256 } from '@noble/hashes/sha3';
import { Any } from '../../../proto/core/google/protobuf/any_pb.js';
import { Coin } from '../../../proto/core/cosmos/base/v1beta1/coin_pb.js';
import { PubKey as Secp256k1PubKey } from '../../../proto/core/cosmos/crypto/secp256k1/keys_pb.js';
import { SignMode } from '../../../proto/core/cosmos/tx/signing/v1beta1/signing_pb.js';
import {
  AuthInfo,
  Fee,
  ModeInfo,
  SignDoc,
  SignerInfo,
  TxBody,
  TxRaw,
} from '../../../proto/core/cosmos/tx/v1beta1/tx_pb.js';
import { type StdFee, getDefaultStdFee } from '../../../utils/fee.js';
import { base64ToUint8Array } from '../../utils/encoding.js';
import type { Msgs } from '../modules/msgs.js';

export interface SignerDetails {
  /** Signer public key in base64, or an already-packed `Any`. */
  pubKey: string | Any;
  sequence: number;
  accountNumber: number;
}

export interface CreateTransactionWithSignersArgs {
  fee?: StdFee;
  memo?: string;
  chainId: string;
  message: Msgs | Msgs[];
  signers: SignerDetails | SignerDetails[];
  signMode?: SignMode;
  /** Height after which the transaction is no longer valid. */
  timeoutHeight?: number;
}

export interface CreateTransactionArgs extends Omit<CreateTransactionWithSignersArgs, 'signers'> {
  /** Signer public key in base64. */
  pubKey: string;
  sequence: number;
  accountNumber: number;
}

export interface CreateTransactionResult {
  txRaw: TxRaw;
  signDoc: SignDoc;
  bodyBytes: Uint8Array;
  signers: SignerDetails | SignerDetails[];
  signer: SignerDetails;
  authInfoBytes: Uint8Array;
  /** `SignDoc` serialized to binary. */
  signBytes: Uint8Array;
  /** keccak256 of {@link signBytes}. */
  signHashedBytes: Uint8Array;
}

/** Response of a Cosmos wallet's `signDirect`. */
export interface DirectSignResponse {
  signed: { bodyBytes: Uint8Array; authInfoBytes: Uint8Array; chainId: string; accountNumber: bigint };
  signature: { pub_key?: { type: string; value: string }; signature: string };
}

/** Injective signers use `ethsecp256k1` keys; the key bytes are wrapped exactly like a Cosmos secp256k1 key. */
const getPublicKey = (chainId: string, key: string | Any): Any => {
  if (typeof key !== 'string') {
    return key;
  }

  const typeUrl = chainId.startsWith('injective')
    ? '/injective.crypto.v1beta1.ethsecp256k1.PubKey'
    : chainId.startsWith('evmos')
      ? '/ethermint.crypto.v1.ethsecp256k1.PubKey'
      : '/cosmos.crypto.secp256k1.PubKey';

  return Any.create({
    typeUrl,
    value: Secp256k1PubKey.toBinary(Secp256k1PubKey.create({ key: base64ToUint8Array(key) })),
  });
};

const createBody = ({
  message,
  memo,
  timeoutHeight,
}: {
  message: Msgs | Msgs[];
  memo: string;
  timeoutHeight?: number;
}) => {
  const messages = Array.isArray(message) ? message : [message];
  const typeUrl = (type: string) => `${type.startsWith('/') ? '' : '/'}${type}`;
  const body = TxBody.create({
    messages: messages.map(msg => Any.create({ typeUrl: typeUrl(msg.toDirectSign().type), value: msg.toBinary() })),
    memo,
  });

  if (timeoutHeight) {
    body.timeoutHeight = BigInt(timeoutHeight);
  }

  return body;
};

const createFee = (fee: StdFee): Fee => {
  const [feeAmount] = fee.amount;
  const feeProto = Fee.create({
    gasLimit: BigInt(Number.parseInt(fee.gas, 10)),
    amount: feeAmount ? [Coin.create({ amount: feeAmount.amount, denom: feeAmount.denom })] : [],
  });

  if (fee.payer) {
    feeProto.payer = fee.payer;
  }

  if (fee.granter) {
    feeProto.granter = fee.granter;
  }

  return feeProto;
};

const createSignerInfo = (chainId: string, mode: SignMode, signer: SignerDetails): SignerInfo =>
  SignerInfo.create({
    publicKey: getPublicKey(chainId, signer.pubKey),
    sequence: BigInt(signer.sequence),
    modeInfo: ModeInfo.create({ sum: { oneofKind: 'single', single: { mode } } }),
  });

/** Builds the unsigned `TxRaw` and the DIRECT `SignDoc` for one or more signers (the first signs the doc). */
export const createTransactionWithSigners = ({
  signers,
  chainId,
  message,
  timeoutHeight,
  memo = '',
  fee = getDefaultStdFee(),
  signMode = SignMode.DIRECT,
}: CreateTransactionWithSignersArgs): CreateTransactionResult => {
  const actualSigners = Array.isArray(signers) ? signers : [signers];
  const [signer] = actualSigners;

  if (!signer) {
    throw new Error('At least one signer is required');
  }

  const bodyBytes = TxBody.toBinary(createBody({ message, memo, timeoutHeight }));
  const authInfoBytes = AuthInfo.toBinary(
    AuthInfo.create({
      signerInfos: actualSigners.map(s => createSignerInfo(chainId, signMode, s)),
      fee: createFee(fee),
    }),
  );

  const signDoc = SignDoc.create({
    accountNumber: BigInt(signer.accountNumber),
    chainId,
    bodyBytes,
    authInfoBytes,
  });
  const signBytes = SignDoc.toBinary(signDoc);

  return {
    txRaw: TxRaw.create({ authInfoBytes, bodyBytes }),
    signDoc,
    signers,
    signer,
    signBytes,
    signHashedBytes: keccak_256(signBytes),
    bodyBytes,
    authInfoBytes,
  };
};

export const createTransaction = (args: CreateTransactionArgs): CreateTransactionResult =>
  createTransactionWithSigners({
    ...args,
    signers: { pubKey: args.pubKey, accountNumber: args.accountNumber, sequence: args.sequence },
  });

export const createTxRawFromSigResponse = (response: TxRaw | DirectSignResponse): TxRaw => {
  if (!('signed' in response)) {
    return response;
  }

  return TxRaw.create({
    authInfoBytes: response.signed.authInfoBytes,
    bodyBytes: response.signed.bodyBytes,
    signatures: [base64ToUint8Array(response.signature.signature)],
  });
};
