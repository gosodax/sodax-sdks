import { invariant } from './invariant.js';

export interface SerializedToken {
  chainId: number;
  address: `0x${string}`;
  decimals: number;
  symbol: string;
  name?: string;
  projectLink?: string;
}

/** An ERC20 token: the only currency kind SODAX's concentrated-liquidity code handles. */
export class Token {
  public readonly isNative = false as const;
  public readonly isToken = true as const;
  public readonly chainId: number;
  public readonly address: `0x${string}`;
  public readonly decimals: number;
  public readonly symbol: string;
  public readonly name?: string;
  public readonly projectLink?: string;

  public constructor(
    chainId: number,
    address: `0x${string}`,
    decimals: number,
    symbol: string,
    name?: string,
    projectLink?: string,
  ) {
    invariant(decimals >= 0 && decimals < 255 && Number.isInteger(decimals), 'DECIMALS');
    this.chainId = chainId;
    this.decimals = decimals;
    this.symbol = symbol;
    this.name = name;
    this.address = address;
    this.projectLink = projectLink;
  }

  /** True when both tokens have the same chain id and address. */
  public equals(other: Token): boolean {
    return other.isToken && this.chainId === other.chainId && this.address === other.address;
  }

  /** True when this token's address sorts before `other`'s; throws on equal addresses or different chains. */
  public sortsBefore(other: Token): boolean {
    invariant(this.chainId === other.chainId, 'CHAIN_IDS');
    invariant(this.address !== other.address, 'ADDRESSES');
    return this.address.toLowerCase() < other.address.toLowerCase();
  }

  public get wrapped(): Token {
    return this;
  }

  public get asToken(): Token {
    return this.wrapped;
  }

  public get serialize(): SerializedToken {
    return {
      address: this.address,
      chainId: this.chainId,
      decimals: this.decimals,
      symbol: this.symbol,
      name: this.name,
      projectLink: this.projectLink,
    };
  }
}
