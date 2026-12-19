import { type BigintIsh, Rounding } from './constants.js';
import { formatFixed, type NumberFormat } from './format.js';
import { invariant } from './invariant.js';

/** `a / b` for non-negative `a` and positive `b`, rounded once by `rounding`. */
function roundDiv(a: bigint, b: bigint, rounding: Rounding): bigint {
  const quotient = a / b;
  const remainder = a % b;
  if (remainder === 0n) return quotient;
  if (rounding === Rounding.ROUND_UP || (rounding === Rounding.ROUND_HALF_UP && remainder * 2n >= b)) {
    return quotient + 1n;
  }
  return quotient;
}

/** True when `num / den >= 10^exponent`. */
function atLeastPowerOfTen(num: bigint, den: bigint, exponent: number): boolean {
  return exponent >= 0 ? num >= den * 10n ** BigInt(exponent) : num * 10n ** BigInt(-exponent) >= den;
}

/** Plain decimal string of `mantissa * 10^exponent`, without trailing fractional zeros. */
function toPlainString(mantissa: bigint, exponent: number): string {
  if (mantissa === 0n) return '0';
  let m = mantissa;
  let e = exponent;
  while (e < 0 && m % 10n === 0n) {
    m /= 10n;
    e++;
  }
  const digits = m.toString();
  if (e >= 0) return digits + '0'.repeat(e);
  const padded = digits.padStart(-e + 1, '0');
  return `${padded.slice(0, padded.length + e)}.${padded.slice(padded.length + e)}`;
}

/**
 * `numerator / denominator` to `significantDigits`, as upstream computes it with decimal.js-light: the division
 * truncates to `significantDigits + 1` digits, then `toSignificantDigits` rounds that with `rounding`.
 */
function divideToSignificant(
  numerator: bigint,
  denominator: bigint,
  significantDigits: number,
  rounding: Rounding,
): string {
  invariant(denominator !== 0n, 'Division by zero');
  const negative = numerator < 0n !== denominator < 0n;
  const num = numerator < 0n ? -numerator : numerator;
  const den = denominator < 0n ? -denominator : denominator;
  if (num === 0n) return '0';

  let exponent = num.toString().length - den.toString().length;
  while (!atLeastPowerOfTen(num, den, exponent)) exponent--;
  while (atLeastPowerOfTen(num, den, exponent + 1)) exponent++;

  const scale = significantDigits - exponent;
  const first = scale >= 0 ? (num * 10n ** BigInt(scale)) / den : num / (den * 10n ** BigInt(-scale));
  const drop = first.toString().length - significantDigits;
  const second = drop > 0 ? roundDiv(first, 10n ** BigInt(drop), rounding) : first;
  const plain = toPlainString(second, Math.max(drop, 0) - scale);
  return negative ? `-${plain}` : plain;
}

/** Rounds `numerator / denominator` to `decimalPlaces` in one step, like big.js `div` with `Big.DP`/`Big.RM`. */
function divideToFixed(numerator: bigint, denominator: bigint, decimalPlaces: number, rounding: Rounding): string {
  invariant(denominator !== 0n, 'Division by zero');
  const negative = numerator < 0n !== denominator < 0n;
  const num = numerator < 0n ? -numerator : numerator;
  const den = denominator < 0n ? -denominator : denominator;
  const quotient = roundDiv(num * 10n ** BigInt(decimalPlaces), den, rounding);
  const digits = quotient.toString().padStart(decimalPlaces + 1, '0');
  const intPart = digits.slice(0, digits.length - decimalPlaces);
  const fixed = decimalPlaces > 0 ? `${intPart}.${digits.slice(-decimalPlaces)}` : intPart;
  // big.js 5 prints a negative result that rounds to zero without its sign.
  return negative && quotient !== 0n ? `-${fixed}` : fixed;
}

export class Fraction {
  public readonly numerator: bigint;
  public readonly denominator: bigint;

  public constructor(numerator: BigintIsh, denominator: BigintIsh = 1n) {
    this.numerator = BigInt(numerator);
    this.denominator = BigInt(denominator);
  }

  private static tryParseFraction(fractionish: BigintIsh | Fraction): Fraction {
    if (typeof fractionish === 'bigint' || typeof fractionish === 'number' || typeof fractionish === 'string')
      return new Fraction(fractionish);
    if ('numerator' in fractionish && 'denominator' in fractionish) return fractionish;
    throw new Error('Could not parse fraction');
  }

  /** Floor division. */
  public get quotient(): bigint {
    return this.numerator / this.denominator;
  }

  /** Remainder after floor division. */
  public get remainder(): Fraction {
    return new Fraction(this.numerator % this.denominator, this.denominator);
  }

  public invert(): Fraction {
    return new Fraction(this.denominator, this.numerator);
  }

  public add(other: Fraction | BigintIsh): Fraction {
    const otherParsed = Fraction.tryParseFraction(other);
    if (this.denominator === otherParsed.denominator) {
      return new Fraction(this.numerator + otherParsed.numerator, this.denominator);
    }
    return new Fraction(
      this.numerator * otherParsed.denominator + otherParsed.numerator * this.denominator,
      this.denominator * otherParsed.denominator,
    );
  }

  public subtract(other: Fraction | BigintIsh): Fraction {
    const otherParsed = Fraction.tryParseFraction(other);
    if (this.denominator === otherParsed.denominator) {
      return new Fraction(this.numerator - otherParsed.numerator, this.denominator);
    }
    return new Fraction(
      this.numerator * otherParsed.denominator - otherParsed.numerator * this.denominator,
      this.denominator * otherParsed.denominator,
    );
  }

  public lessThan(other: Fraction | BigintIsh): boolean {
    const otherParsed = Fraction.tryParseFraction(other);
    return this.numerator * otherParsed.denominator < otherParsed.numerator * this.denominator;
  }

  public equalTo(other: Fraction | BigintIsh): boolean {
    const otherParsed = Fraction.tryParseFraction(other);
    return this.numerator * otherParsed.denominator === otherParsed.numerator * this.denominator;
  }

  public greaterThan(other: Fraction | BigintIsh): boolean {
    const otherParsed = Fraction.tryParseFraction(other);
    return this.numerator * otherParsed.denominator > otherParsed.numerator * this.denominator;
  }

  public multiply(other: Fraction | BigintIsh): Fraction {
    const otherParsed = Fraction.tryParseFraction(other);
    return new Fraction(this.numerator * otherParsed.numerator, this.denominator * otherParsed.denominator);
  }

  public divide(other: Fraction | BigintIsh): Fraction {
    const otherParsed = Fraction.tryParseFraction(other);
    return new Fraction(this.numerator * otherParsed.denominator, this.denominator * otherParsed.numerator);
  }

  public toSignificant(
    significantDigits: number,
    format: NumberFormat = { groupSeparator: '' },
    rounding: Rounding = Rounding.ROUND_HALF_UP,
  ): string {
    invariant(Number.isInteger(significantDigits), `${significantDigits} is not an integer.`);
    invariant(significantDigits > 0, `${significantDigits} is not positive.`);

    return formatFixed(divideToSignificant(this.numerator, this.denominator, significantDigits, rounding), format);
  }

  public toFixed(
    decimalPlaces: number,
    format: NumberFormat = { groupSeparator: '' },
    rounding: Rounding = Rounding.ROUND_HALF_UP,
  ): string {
    invariant(Number.isInteger(decimalPlaces), `${decimalPlaces} is not an integer.`);
    invariant(decimalPlaces >= 0, `${decimalPlaces} is negative.`);

    return formatFixed(divideToFixed(this.numerator, this.denominator, decimalPlaces, rounding), format);
  }

  /** Converts any subclass back to a plain fraction. */
  public get asFraction(): Fraction {
    return new Fraction(this.numerator, this.denominator);
  }
}
