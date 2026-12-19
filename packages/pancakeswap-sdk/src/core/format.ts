/** Formatting options accepted by `toSignificant` / `toFixed`, as in the `toformat` package. */
export type NumberFormat = {
  decimalSeparator?: string;
  groupSeparator?: string;
  groupSize?: number;
  secondaryGroupSize?: number;
  fractionGroupSeparator?: string;
  fractionGroupSize?: number;
};

// toformat's constructor-level defaults, used for any key the caller's format leaves out.
const DEFAULT_FORMAT: Required<NumberFormat> = {
  decimalSeparator: '.',
  groupSeparator: ',',
  groupSize: 3,
  secondaryGroupSize: 0,
  fractionGroupSeparator: '',
  fractionGroupSize: 0,
};

/** Applies `format` to a plain fixed-point string (`-?\d+(\.\d+)?`), matching `toformat`'s `toFormat`. */
export function formatFixed(fixed: string, format: NumberFormat): string {
  const fmt = { ...DEFAULT_FORMAT, ...withoutUndefined(format) };
  const negative = fixed.startsWith('-');
  const [intPart = '', fracPart] = fixed.split('.');
  let intp = intPart;

  if (fmt.groupSeparator) {
    const intd = negative ? intPart.slice(1) : intPart;
    let nd = intd.length;
    let g1: number;
    let g2: number;
    if (fmt.secondaryGroupSize) {
      g1 = +fmt.secondaryGroupSize;
      g2 = +fmt.groupSize;
      nd -= g2;
    } else {
      g1 = +fmt.groupSize;
      g2 = +fmt.secondaryGroupSize;
    }
    if (g1 > 0 && nd > 0) {
      let i = nd % g1 || g1;
      intp = intd.slice(0, i);
      for (; i < nd; i += g1) intp += fmt.groupSeparator + intd.slice(i, i + g1);
      if (g2 > 0) intp += fmt.groupSeparator + intd.slice(i);
      if (negative) intp = `-${intp}`;
    }
  }

  if (!fracPart) return intp;

  let fracp = fracPart;
  const fractionGroupSize = +fmt.fractionGroupSize;
  if (fmt.fractionGroupSeparator && fractionGroupSize) {
    fracp = fracp.replace(new RegExp(`\\d{${fractionGroupSize}}\\B`, 'g'), `$&${fmt.fractionGroupSeparator}`);
  }
  return intp + fmt.decimalSeparator + fracp;
}

function withoutUndefined(format: NumberFormat): NumberFormat {
  return Object.fromEntries(Object.entries(format).filter(([, value]) => value !== undefined));
}
