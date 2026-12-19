export function mulDivRoundingUp(a: bigint, b: bigint, denominator: bigint): bigint {
  const product = a * b;
  let result = product / denominator;
  if (product % denominator !== 0n) result = result + 1n;
  return result;
}
