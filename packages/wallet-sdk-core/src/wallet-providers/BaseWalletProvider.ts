import { shallowMerge } from '../utils/index.js';

/**
 * Holds a provider's `defaults` and merges per-call options over them. Every `TDefaults` field must be optional: with
 * no defaults given, `{}` is cast to it and a missing field goes unnoticed.
 */
export abstract class BaseWalletProvider<TDefaults extends object> {
  protected readonly defaults: TDefaults;

  constructor(defaults: TDefaults | undefined) {
    this.defaults = (defaults ?? {}) as TDefaults;
  }

  /** Subclasses may narrow the return type to a chain-specific brand (e.g. `Address`). */
  abstract getWalletAddress(): Promise<string>;

  /** For defaults grouped per method, e.g. `defaults.sendTransaction`. */
  protected mergePolicy<K extends keyof TDefaults>(
    key: K,
    options?: TDefaults[K] extends infer V ? (V extends object ? V : never) : never,
  ): TDefaults[K] extends infer V ? (V extends object ? V : never) : never {
    return shallowMerge(
      this.defaults[key] as object | undefined,
      options as object | undefined,
    ) as TDefaults[K] extends infer V ? (V extends object ? V : never) : never;
  }

  /** For flat defaults. */
  protected mergeDefaults(options?: Partial<TDefaults>): TDefaults {
    return shallowMerge(this.defaults, options as TDefaults);
  }
}
