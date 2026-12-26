// Test-only: what makes a field a cache, for the fields `scripts/instance-state.json` lists as one.
import { expect } from 'vitest';

/**
 * Shows that what `ask` fills is a cache, which can be dropped without changing a result: an instance that has
 * answered asks for less the second time, and a new instance gives the same answer at the full cost.
 *
 * @param cost - What has been asked of the network so far, in requests.
 */
export async function expectDroppableCache<Service>({
  make,
  ask,
  cost,
}: {
  make: () => Service;
  ask: (service: Service) => unknown;
  cost: () => number;
}): Promise<void> {
  const answered = make();
  const first = await ask(answered);
  const fullCost = cost();
  expect(fullCost, 'the first answer costs a request').toBeGreaterThan(0);

  expect(await ask(answered), 'the answer from the cache').toEqual(first);
  const cachedCost = cost() - fullCost;
  expect(cachedCost, 'the cache saves a request').toBeLessThan(fullCost);

  expect(await ask(make()), 'the answer of a new instance').toEqual(first);
  expect(cost() - fullCost - cachedCost, 'a new instance has no cache').toBe(fullCost);
}
