
/**
 * Check if an XDR union value has a given `type` discriminant, and if so narrow
 * @param value - the XDR union value to check
 * @param type - the expected type discriminant
 * @returns `true` if `value.type === type`, and narrows the type of `value` to that variant; otherwise `false`
 */
// SODAX: removed the unused `expectUnionVariant`.
export function isUnionVariant<
  U extends { readonly type: string },
  K extends U["type"],
>(value: U, type: K): value is Extract<U, { readonly type: K }> {
  return value.type === type;
}
