// DX wrapper: `Int128` exposes `Int128Parts` as a single `bigint`. The XDR
// wire shape is the {hi, lo} struct (from `generated/int128-parts.ts`); this
// class hides that split behind a bigint value, which is what callers want.
import {
  BigIntValue,
  bigIntTo128Parts,
  partsTo128BigInt,
} from "../values/bigint-value.js";
import { intRange } from "../values/bigint-parts.js";
import {
  Int128Parts,
  type Int128PartsWire,
} from "../generated/int128-parts.js";

// SODAX: upstream destructures into MIN and MAX, which bundlers cannot drop when unused.
const RANGE = intRange(true, 128);

export class Int128 extends BigIntValue {
  static readonly signed = true;
  static readonly bits = 128 as const;

  // Kept for parity with the legacy LargeInt-based class: callers range-check
  // against these (`if (v > Int128.MAX_VALUE)`), and in JS a missing static
  // would compare against `undefined` and silently pass.
  static readonly MIN_VALUE = RANGE[0];
  static readonly MAX_VALUE = RANGE[1];

  // Reuse the generated `Int128Parts` schema — the wire shape is identical.
  static readonly schema = Int128Parts.schema;

  toXdrObject(): Int128PartsWire {
    return bigIntTo128Parts(this.value, true);
  }

  toParts(): Int128PartsWire {
    return this.toXdrObject();
  }

  static fromXdrObject(wire: Int128PartsWire): Int128 {
    return new Int128(partsTo128BigInt(wire, true));
  }
}
