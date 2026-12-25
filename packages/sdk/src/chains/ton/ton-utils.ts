// Byte layouts here must match the relay (verifier, NEAR contract) exactly: a wrong comment cell is silently skipped,
// a wrong jetton body bounces, and a wrong address misdirects a release.
import { Buffer } from 'buffer';
import { Address, beginCell, type Cell } from '@sodax/ton-sdk';
import type { Hex } from 'viem';
import { tonWalletHash } from '../../delivery/ton.js';

export { tonIdentityBytes } from '../../delivery/ton.js';

export const JETTON_TRANSFER_OP = 0x0f8a7ea5;

/** TEP-74 jetton `transfer_notification` op code — what the reserve receives for a jetton deposit. */
export const JETTON_TRANSFER_NOTIFICATION_OP = 0x7362d09c;

/** Account id of the v4R2 StateInit; another wallet version (e.g. W5) has a different address for the same key. */
export function tonWalletAddress(publicKey: string): Address {
  return new Address(0, Buffer.from(tonWalletHash(publicKey).slice(2), 'hex'));
}

/** The recipient word the NEAR contract reads. */
export function tonAddressHash(address: Address | string): Hex {
  const parsed = typeof address === 'string' ? Address.parse(address) : address;
  return `0x${Buffer.from(parsed.hash).toString('hex')}`;
}

/** Canonical raw `workchain:hex` form, for comparing any friendly or raw variant. */
export function normalizeTonAddress(address: string): string {
  return Address.parse(address).toRawString();
}

/** Op prefix 0 then the raw 32 bytes: a native TON deposit's body and a jetton deposit's `forward_payload`. */
export function buildTonCommentBody(payloadHash: string): Cell {
  const bytes = Buffer.from(payloadHash.replace(/^0x/, ''), 'hex');
  if (bytes.length !== 32) throw new Error(`[buildTonCommentBody] payloadHash must be 32 bytes, got ${bytes.length}`);
  return beginCell().storeUint(0, 32).storeBuffer(bytes).endCell();
}

/** Sent to the depositor's OWN jetton wallet; too small a `forwardTon` (e.g. 1 nanoton) bounces the jettons back. */
export function buildJettonDepositBody(opts: {
  reserve: string;
  amount: bigint;
  payloadHash: string;
  responseAddress: string;
  forwardTon: bigint;
}): Cell {
  return beginCell()
    .storeUint(JETTON_TRANSFER_OP, 32)
    .storeUint(0n, 64) // query_id
    .storeCoins(opts.amount)
    .storeAddress(Address.parse(opts.reserve)) // destination OWNER, not its jetton wallet
    .storeAddress(Address.parse(opts.responseAddress)) // excess TON refunds here
    .storeBit(0) // no custom_payload
    .storeCoins(opts.forwardTon)
    .storeBit(1) // forward_payload in a ref
    .storeRef(buildTonCommentBody(opts.payloadHash))
    .endCell();
}

/** `null` when the body is not a 32-byte op-0 comment. */
export function parseTonComment(body: Cell): Hex | null {
  const slice = body.beginParse();
  if (slice.remainingBits < 32 || slice.loadUint(32) !== 0) return null;
  if (slice.remainingBits < 256) return null;
  return `0x${slice.loadBuffer(32).toString('hex')}`;
}

export function parseJettonNotificationMemo(body: Cell): Hex | null {
  try {
    const s = body.beginParse();
    if (s.remainingBits < 32 || s.loadUint(32) !== JETTON_TRANSFER_NOTIFICATION_OP) return null;
    s.loadUintBig(64); // query_id
    s.loadCoins(); // amount
    s.loadAddress(); // sender
    const inRef = s.loadBit();
    return parseTonComment(inRef ? s.loadRef() : s.asCell());
  } catch {
    return null;
  }
}

/** Shown to the user as text (payload type `txt`); must be byte-identical to the NEAR contract's rebuild. */
export function tonWithdrawSignText(messageHash: string): string {
  const hex = messageHash.startsWith('0x') ? messageHash : `0x${messageHash}`;
  return `SODAX withdrawal\nmessage: ${hex.toLowerCase()}`;
}

/**
 * Pre-sha256 bytes: `0xffff ‖ "ton-connect/sign-data/" ‖ wc (i32) ‖ addrHash ‖ domainLen (u32) ‖ domain ‖ ts (u64) ‖
 * "txt"|"bin" ‖ payloadLen (u32) ‖ payload`, all BE. A raw-key provider signs sha256 of this.
 */
export function tonSignDataMessage(p: {
  workchain: number;
  addressHash: Uint8Array;
  domain: string;
  timestamp: number;
  payload: Uint8Array;
  payloadType: 'txt' | 'bin';
}): Buffer {
  if (p.addressHash.length !== 32) {
    throw new Error(`[tonSignDataMessage] addressHash must be 32 bytes, got ${p.addressHash.length}`);
  }
  const domain = Buffer.from(p.domain, 'utf8');
  const workchain = Buffer.alloc(4);
  workchain.writeInt32BE(p.workchain, 0);
  const domainLen = Buffer.alloc(4);
  domainLen.writeUInt32BE(domain.length, 0);
  const timestamp = Buffer.alloc(8);
  timestamp.writeBigUInt64BE(BigInt(p.timestamp), 0);
  const payloadLen = Buffer.alloc(4);
  payloadLen.writeUInt32BE(p.payload.length, 0);
  return Buffer.concat([
    Buffer.from([0xff, 0xff]),
    Buffer.from('ton-connect/sign-data/', 'ascii'),
    workchain,
    Buffer.from(p.addressHash),
    domainLen,
    domain,
    timestamp,
    Buffer.from(p.payloadType, 'ascii'),
    payloadLen,
    Buffer.from(p.payload),
  ]);
}
