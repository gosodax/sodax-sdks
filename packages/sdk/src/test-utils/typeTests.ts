/** True when `A` and `B` are one type, not only assignable to each other. */
export type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** The chain a call acts on, read from the first parameter of a feature method. */
export type ActingChain<P> = P extends { params: { srcChainKey: infer K } }
  ? K
  : P extends { srcChainKey: infer K }
    ? K
    : P extends { chainKey: infer K }
      ? K
      : never;
