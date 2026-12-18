import type { MsgExecuteContract } from './wasm/msgs/MsgExecuteContract.js';
import type { MsgExecuteContractCompat } from './wasm/msgs/MsgExecuteContractCompat.js';

/** Every message SODAX packs into an Injective transaction. */
export type Msgs = MsgExecuteContract | MsgExecuteContractCompat;
