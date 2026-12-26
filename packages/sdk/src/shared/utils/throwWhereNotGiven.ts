/**
 * Gives `target` a property for every name of `entryOf` it lacks. Reading one throws, naming the entry that brings
 * it. Such a property is not enumerable, so copying or printing `target` does not read it.
 */
export function throwWhereNotGiven<T extends object>(
  target: Partial<T>,
  entryOf: { readonly [Name in keyof T]: string },
  describe: (name: string, entry: string) => string,
): asserts target is T {
  for (const [name, entry] of Object.entries<string>(entryOf)) {
    if (name in target) continue;
    Object.defineProperty(target, name, {
      get: () => {
        throw new Error(describe(name, entry));
      },
    });
  }
}
