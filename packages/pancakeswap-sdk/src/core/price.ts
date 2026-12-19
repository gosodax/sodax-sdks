import type { BigintIsh, Rounding } from './constants.js';
import { Fraction } from './fraction.js';
import type { NumberFormat } from './format.js';
import { invariant } from './invariant.js';
import type { Token } from './token.js';

/** The price of `baseCurrency` in `quoteCurrency`, held as a raw ratio and scaled by decimals for display. */
export class Price<TBase extends Token, TQuote extends Token> extends Fraction {
  public readonly baseCurrency: TBase;
  public readonly quoteCurrency: TQuote;
  /** Adjusts the raw ratio for the base and quote decimals. */
  public readonly scalar: Fraction;

  public constructor(baseCurrency: TBase, quoteCurrency: TQuote, denominator: BigintIsh, numerator: BigintIsh) {
    super(numerator, denominator);
    this.baseCurrency = baseCurrency;
    this.quoteCurrency = quoteCurrency;
    this.scalar = new Fraction(10n ** BigInt(baseCurrency.decimals), 10n ** BigInt(quoteCurrency.decimals));
  }

  /** Flips the price, switching the base and quote currency. */
  public override invert(): Price<TQuote, TBase> {
    return new Price(this.quoteCurrency, this.baseCurrency, this.numerator, this.denominator);
  }

  /** Multiplies by a price whose base currency is this price's quote currency. */
  public override multiply<TOtherQuote extends Token>(other: Price<TQuote, TOtherQuote>): Price<TBase, TOtherQuote> {
    invariant(this.quoteCurrency.equals(other.baseCurrency), 'TOKEN');
    const fraction = super.multiply(other);
    return new Price(this.baseCurrency, other.quoteCurrency, fraction.denominator, fraction.numerator);
  }

  private get adjustedForDecimals(): Fraction {
    return super.multiply(this.scalar);
  }

  public override toSignificant(significantDigits = 6, format?: NumberFormat, rounding?: Rounding): string {
    return this.adjustedForDecimals.toSignificant(significantDigits, format, rounding);
  }

  public override toFixed(decimalPlaces = 4, format?: NumberFormat, rounding?: Rounding): string {
    return this.adjustedForDecimals.toFixed(decimalPlaces, format, rounding);
  }

  /** Tokens need no wrapping, so this is a copy of the price. */
  public get wrapped(): Price<TBase, TQuote> {
    return new Price(this.baseCurrency, this.quoteCurrency, this.denominator, this.numerator);
  }
}
