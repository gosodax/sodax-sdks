import {
  type Address,
  type Hex,
  type AbiFunction,
  type DecodeFunctionDataReturnType,
  decodeAbiParameters,
  decodeFunctionData,
  parseAbiItem,
  toFunctionSelector,
} from 'viem';
import { ENTRY_POINT_06 } from '@/privy/constants.js';

// The wallet's top-level executions an op may carry the send as.
const EXECUTE = parseAbiItem('function execute(address target, uint256 value, bytes data)');
const EXECUTE_BATCH = parseAbiItem('function executeBatch((address target, uint256 value, bytes data)[] calls)');
const EXECUTE_7579 = parseAbiItem('function execute(bytes32 mode, bytes executionCalldata)');
const EXECUTE_ARRAYS = parseAbiItem('function executeBatch(address[] dest, uint256[] value, bytes[] func)');
const EXECUTE_WITH_OPERATION = parseAbiItem('function execute(address to, uint256 value, bytes data, uint8 operation)');
const SAFE_EXECUTE_USER_OP = parseAbiItem(
  'function executeUserOp(address to, uint256 value, bytes data, uint8 operation)',
);
const BICONOMY_EXECUTE = parseAbiItem('function execute_ncC(address dest, uint256 value, bytes func)');
const BICONOMY_EXECUTE_ARRAYS = parseAbiItem(
  'function executeBatch_y6U(address[] dest, uint256[] value, bytes[] func)',
);
// v0.7+ EntryPoints call the account with the op itself when callData starts with this selector; the rest is the call.
const EXECUTE_USER_OP_SELECTOR = toFunctionSelector(
  'function executeUserOp((address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature) userOp, bytes32 userOpHash)',
);

export type Execution = { readonly target: Address; readonly value: bigint; readonly data: Hex };

/**
 * The arguments of a call to `item`. Dirty address padding or trailing bytes are accepted: the op is the user's own
 * signed call, and Solidity's decoder either reverts it (a failed op) or reads the same address.
 */
function argsOf<const item extends AbiFunction>(
  item: item,
  callData: Hex,
): DecodeFunctionDataReturnType<[item]>['args'] {
  const abi: readonly AbiFunction[] = [item];
  return decodeFunctionData({ abi, data: callData }).args as DecodeFunctionDataReturnType<[item]>['args'];
}

const ACCOUNT_DECODERS = new Map<string, (callData: Hex) => readonly Execution[]>([
  [
    toFunctionSelector(EXECUTE),
    callData => {
      const [target, value, data] = argsOf(EXECUTE, callData);
      return [{ target, value, data }];
    },
  ],
  [toFunctionSelector(EXECUTE_BATCH), callData => argsOf(EXECUTE_BATCH, callData)[0]],
  [
    toFunctionSelector(EXECUTE_7579),
    callData => {
      const [mode, executionCalldata] = argsOf(EXECUTE_7579, callData);
      return erc7579Calls(mode, executionCalldata);
    },
  ],
  [toFunctionSelector(EXECUTE_ARRAYS), callData => arrayCalls(argsOf(EXECUTE_ARRAYS, callData))],
  [toFunctionSelector(EXECUTE_WITH_OPERATION), callData => plainCall(argsOf(EXECUTE_WITH_OPERATION, callData))],
  [toFunctionSelector(SAFE_EXECUTE_USER_OP), callData => plainCall(argsOf(SAFE_EXECUTE_USER_OP, callData))],
  [
    toFunctionSelector(BICONOMY_EXECUTE),
    callData => {
      const [target, value, data] = argsOf(BICONOMY_EXECUTE, callData);
      return [{ target, value, data }];
    },
  ],
  [toFunctionSelector(BICONOMY_EXECUTE_ARRAYS), callData => arrayCalls(argsOf(BICONOMY_EXECUTE_ARRAYS, callData))],
]);

/**
 * The plain calls the wallet's own top-level execution in `callData` makes; none for delegatecall, try mode, an
 * unknown selector or a decode failure. Arguments of a call to another contract that merely describe this send
 * never count.
 */
export function topLevelCalls(entryPoint: Address, callData: Hex): readonly Execution[] {
  const selector = callData.slice(0, 10).toLowerCase();
  // Unwrapped once: the EntryPoint only checks the outer selector.
  if (selector === EXECUTE_USER_OP_SELECTOR && entryPoint !== ENTRY_POINT_06) {
    return accountCalls(`0x${callData.slice(10)}`);
  }
  return accountCalls(callData);
}

function accountCalls(callData: Hex): readonly Execution[] {
  const decode = ACCOUNT_DECODERS.get(callData.slice(0, 10).toLowerCase());
  try {
    return decode?.(callData) ?? [];
  } catch {
    return [];
  }
}

/** A 4-argument execution: operation 0 is a call; 1 (delegatecall) carries no call of the send. */
function plainCall([target, value, data, operation]: readonly [Address, bigint, Hex, number]): readonly Execution[] {
  return operation === 0 ? [{ target, value, data }] : [];
}

/** Parallel arrays, as the account checks them: an empty value array means no value. */
function arrayCalls([targets, values, datas]: readonly [
  readonly Address[],
  readonly bigint[],
  readonly Hex[],
]): readonly Execution[] {
  if (targets.length !== datas.length || (values.length !== 0 && values.length !== targets.length)) return [];
  return targets.map((target, i) => ({ target, value: values[i] ?? 0n, data: datas[i] ?? '0x' }));
}

/**
 * ERC-7579 single or batch calls in the default exec type only: in try mode a failed call leaves the op
 * successful. Delegatecall, static and other call types carry no call of the send.
 */
function erc7579Calls(mode: Hex, executionCalldata: Hex): readonly Execution[] {
  const callType = mode.slice(2, 4);
  const execType = mode.slice(4, 6);
  if (execType !== '00') return [];
  if (callType === '01') {
    return decodeAbiParameters(EXECUTE_BATCH.inputs, executionCalldata)[0];
  }
  if (callType !== '00') return [];
  // A single call is target (20 bytes) ‖ value (32 bytes) ‖ data; a shorter one does not decode.
  if (executionCalldata.length < 2 + 2 * 52) throw new Error('Short ERC-7579 single call.');
  return [
    {
      target: `0x${executionCalldata.slice(2, 42)}`,
      value: BigInt(`0x${executionCalldata.slice(42, 106)}`),
      data: `0x${executionCalldata.slice(106)}`,
    },
  ];
}
