import {
  concat,
  encodeAbiParameters,
  encodePacked,
  type Hex,
  hexToNumber,
  keccak256,
  pad,
  parseAbiParameters,
  sliceHex,
  trim,
  zeroAddress,
} from 'viem';
import { invariant } from '../core/invariant.js';
import { HOOKS_REGISTRATION_OFFSET } from './constants.js';
import type { BinPoolParameter, CLPoolParameter, EncodedPoolKey, HooksRegistration, PoolKey } from './types.js';

const hooksRegistrationKeys = Object.keys(HOOKS_REGISTRATION_OFFSET) as (keyof HooksRegistration)[];

const encodeHooksRegistration = (hooksRegistration?: HooksRegistration): Hex => {
  let registration = 0;
  if (hooksRegistration) {
    for (const key of hooksRegistrationKeys) {
      if (hooksRegistration[key]) {
        registration |= 1 << HOOKS_REGISTRATION_OFFSET[key];
      }
    }
  }
  return `0x${registration.toString(16).padStart(4, '0')}`;
};

const decodeHooksRegistration = (encoded: Hex): HooksRegistration => {
  const registration = Number.parseInt(encoded, 16);
  invariant(registration >= 0 && registration <= 16383, 'Invalid hooks registration');
  const hooksRegistration: HooksRegistration = {};
  for (const key of hooksRegistrationKeys) {
    if (registration & (1 << HOOKS_REGISTRATION_OFFSET[key])) {
      hooksRegistration[key] = true;
    }
  }
  return hooksRegistration;
};

export const encodeCLPoolParameters = (params: CLPoolParameter): Hex => {
  const hooks = encodeHooksRegistration(params?.hooksRegistration);
  const tickSpacing = encodePacked(['int24'], [params.tickSpacing]);
  return pad(concat([tickSpacing, hooks]));
};

const encodeBinPoolParameters = (params: BinPoolParameter): Hex => {
  const hooks = encodeHooksRegistration(params?.hooksRegistration);
  const binStep = encodePacked(['uint16'], [params.binStep]);
  return pad(concat([binStep, hooks]));
};

const encodePoolParameters = (params: CLPoolParameter | BinPoolParameter): Hex => {
  if ('tickSpacing' in params) {
    return encodeCLPoolParameters(params);
  }
  return encodeBinPoolParameters(params);
};

const decodeCLPoolParameters = (encoded: Hex): CLPoolParameter => {
  const tickSpacing = hexToNumber(sliceHex(encoded, -5, -2), { signed: true });
  const hooksRegistration = decodeHooksRegistration(sliceHex(trim(encoded), -2));
  return { tickSpacing, hooksRegistration };
};

/** Decodes an on-chain CL pool key. */
export const decodePoolKey = (encodedPoolKey: EncodedPoolKey): PoolKey<'CL'> => {
  const { currency0, currency1, hooks, fee, parameters, poolManager } = encodedPoolKey;
  return {
    currency0,
    currency1,
    hooks,
    fee,
    poolManager,
    parameters: decodeCLPoolParameters(parameters),
  };
};

/** `PoolId` is `keccak256(abi.encode(poolKey))`. */
export const getPoolId = ({
  currency0,
  currency1,
  hooks = zeroAddress,
  poolManager,
  fee,
  parameters,
}: PoolKey): Hex => {
  const poolParameter = encodePoolParameters(parameters);
  return keccak256(
    encodeAbiParameters(parseAbiParameters('address, address, address, address, uint24, bytes32'), [
      currency0,
      currency1,
      hooks,
      poolManager,
      fee,
      poolParameter,
    ]),
  );
};
