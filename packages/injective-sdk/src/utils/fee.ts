export const DEFAULT_GAS_LIMIT = 400000;
export const DEFAULT_GAS_PRICE = 160000000;
export const DEFAULT_BLOCK_TIMEOUT_HEIGHT = 60;
export const DEFAULT_BLOCK_TIME_IN_SECONDS = 0.7;

/** Cosmos `StdFee`, plus the optional fee payer the Injective Web3Gateway reads. */
export interface StdFee {
  amount: { denom: string; amount: string }[];
  gas: string;
  payer?: string;
  granter?: string;
  feePayer?: string;
}

const toInteger = (value: string | number): bigint => BigInt(Math.round(Number(value)));

export const getDefaultStdFee = (): StdFee => ({
  amount: [{ amount: (BigInt(DEFAULT_GAS_LIMIT) * BigInt(DEFAULT_GAS_PRICE)).toString(), denom: 'inj' }],
  gas: DEFAULT_GAS_LIMIT.toString(),
  payer: '',
  granter: '',
  feePayer: '',
});

/** Fee for `gas` units at `gasPrice` (both rounded to whole numbers), paid in `inj`. */
export const getStdFee = (args?: {
  payer?: string;
  granter?: string;
  feePayer?: string;
  gas?: string | number;
  gasPrice?: string | number;
}): StdFee => {
  if (!args) {
    return getDefaultStdFee();
  }

  const { payer, granter, feePayer, gasPrice = DEFAULT_GAS_PRICE, gas = DEFAULT_GAS_LIMIT } = args;
  const gasNormalized = toInteger(gas);

  return {
    amount: [{ denom: 'inj', amount: (gasNormalized * toInteger(gasPrice)).toString() }],
    gas: gasNormalized.toString(),
    payer,
    granter,
    feePayer,
  };
};
