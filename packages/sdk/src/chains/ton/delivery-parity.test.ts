import { Buffer } from 'buffer';
import { beginCell, Cell, contractAddress } from '@sodax/ton-sdk';
import { expect, it } from 'vitest';
import { tonWalletHash } from '../../delivery/ton.js';
import { randomBytes, sequence } from '../../test-utils/codecParity.js';
import { tonAddressHash } from './ton-utils.js';

/** The wallet-v4R2 code cell (base64 BoC). Delivery keeps only its hash and depth. */
const WALLET_V4R2_CODE_BOC =
  'te6cckECFAEAAtQAART/APSkE/S88sgLAQIBIAIPAgFIAwYC5tAB0NMDIXGwkl8E4CLXScEgkl8E4ALTHyGCEHBsdWe9IoIQZHN0cr2wkl8F4AP6QDAg+kQByMoHy//J0O1E0IEBQNch9AQwXIEBCPQKb6Exs5JfB+AF0z/IJYIQcGx1Z7qSODDjDQOCEGRzdHK6kl8G4w0EBQB4AfoA9AQw+CdvIjBQCqEhvvLgUIIQcGx1Z4MesXCAGFAEywUmzxZY+gIZ9ADLaRfLH1Jgyz8gyYBA+wAGAIpQBIEBCPRZMO1E0IEBQNcgyAHPFvQAye1UAXKwjiOCEGRzdHKDHrFwgBhQBcsFUAPPFiP6AhPLassfyz/JgED7AJJfA+ICASAHDgIBIAgNAgFYCQoAPbKd+1E0IEBQNch9AQwAsjKB8v/ydABgQEI9ApvoTGACASALDAAZrc52omhAIGuQ64X/wAAZrx32omhAEGuQ64WPwAARuMl+1E0NcLH4AFm9JCtvaiaECAoGuQ+gIYRw1AgIR6STfSmRDOaQPp/5g3gSgBt4EBSJhxWfMYQE+PKDCNcYINMf0x/THwL4I7vyZO1E0NMf0x/T//QE0VFDuvKhUVG68qIF+QFUEGT5EPKj+AAkpMjLH1JAyx9SMMv/UhD0AMntVPgPAdMHIcAAn2xRkyDXSpbTB9QC+wDoMOAhwAHjACHAAuMAAcADkTDjDQOkyMsfEssfy/8QERITAG7SB/oA1NQi+QAFyMoHFcv/ydB3dIAYyMsFywIizxZQBfoCFMtrEszMyXP7AMhAFIEBCPRR8qcCAHCBAQjXGPoA0z/IVCBHgQEI9FHyp4IQbm90ZXB0gBjIywXLAlAGzxZQBPoCFMtqEssfyz/Jc/sAAgBsgQEI1xj6ANM/MFIkgQEI9Fnyp4IQZHN0cnB0gBjIywXLAlAFzxZQA/oCE8tqyx8Syz/Jc/sAAAr0AMntVAj45Sg=';
const TON_SUBWALLET_ID = 698983191;

/** The account id as the TON library builds it from the wallet's code and data cells. */
function libraryWalletHash(publicKey: Uint8Array): string {
  const [code] = Cell.fromBoc(Buffer.from(WALLET_V4R2_CODE_BOC, 'base64'));
  if (!code) throw new Error('The wallet-v4R2 code cell failed to decode');
  const data = beginCell()
    .storeUint(0, 32)
    .storeUint(TON_SUBWALLET_ID, 32)
    .storeBuffer(Buffer.from(publicKey))
    .storeBit(0)
    .endCell();
  return tonAddressHash(contractAddress(0, { code, data }));
}

it('pays a TON release to the wallet-v4R2 account id the TON library derives', () => {
  const next = sequence(860);
  for (let round = 0; round < 200; round++) {
    const publicKey = randomBytes(next, 32);
    const hex = Buffer.from(publicKey).toString('hex');
    expect(tonWalletHash(`0x${hex}`)).toBe(libraryWalletHash(publicKey));
  }
});
