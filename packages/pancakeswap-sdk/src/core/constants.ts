export type BigintIsh = bigint | number | string;

// Not an enum: TypeScript compiles one to a call that bundlers never drop.
export const Rounding = {
  ROUND_DOWN: 0,
  ROUND_HALF_UP: 1,
  ROUND_UP: 2,
} as const;
export type Rounding = (typeof Rounding)[keyof typeof Rounding];

export const MaxUint256 = 0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffn;
