import { type Address, type Hex, decodeAbiParameters, parseAbiParameters, toFunctionSelector } from 'viem';

export type Execution = { readonly target: Address; readonly value: bigint; readonly data: Hex };

const CALL = parseAbiParameters('address target, uint256 value, bytes data');
const CALLS = parseAbiParameters('(address target, uint256 value, bytes data)[]');
const MODE_AND_CALLS = parseAbiParameters('bytes32 mode, bytes executionCalldata');

/**
 * The account layouts seen on Privy's sponsored sends, by selector; each decodes the arguments. Dirty address
 * padding or trailing bytes are accepted: the op is the user's own signed call, and Solidity's decoder either
 * reverts it (a failed op) or reads the same address.
 */
const ACCOUNT_DECODERS = new Map<string, (args: Hex) => readonly Execution[]>([
  [
    toFunctionSelector('execute(address,uint256,bytes)'),
    args => {
      const [target, value, data] = decodeAbiParameters(CALL, args);
      return [{ target, value, data }];
    },
  ],
  [toFunctionSelector('executeBatch((address,uint256,bytes)[])'), args => decodeAbiParameters(CALLS, args)[0]],
  [toFunctionSelector('execute(bytes32,bytes)'), args => erc7579Calls(...decodeAbiParameters(MODE_AND_CALLS, args))],
]);

/**
 * The plain calls the wallet's own top-level execution in `callData` makes: none for a delegatecall or try mode,
 * undefined for a layout this SDK cannot read. Arguments of a call to another contract that merely describe this
 * send never count.
 */
export function topLevelCalls(callData: Hex): readonly Execution[] | undefined {
  try {
    return ACCOUNT_DECODERS.get(callData.slice(0, 10))?.(`0x${callData.slice(10)}`);
  } catch {
    return undefined;
  }
}

/**
 * ERC-7579 single or batch calls in the default exec type only: in try mode a failed call leaves the op
 * successful. Delegatecall, static and other call types carry no call of the send.
 */
function erc7579Calls(mode: Hex, executionCalldata: Hex): readonly Execution[] {
  const callType = mode.slice(2, 4);
  const execType = mode.slice(4, 6);
  if (execType !== '00') return [];
  if (callType === '01') return decodeAbiParameters(CALLS, executionCalldata)[0];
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
