import { merged } from '../utils/merged.js';

/** What an entry of type `Self` that takes settings of type `S` has beside its parts. */
export interface TakesSettings<S extends object, Self> {
  /** What `.with()` was given so far. It is merged over the packaged configuration when an instance is built. */
  readonly settings?: S;
  /** The same entry with `settings` merged over the ones it has. The entry it is called on does not change. */
  readonly with: (settings: S) => Self;
}

type Configurable<Parts extends object, S extends object> = Parts & TakesSettings<S, Configurable<Parts, S>>;

function withSettings<Parts extends object, S extends object>(
  parts: Parts,
  settings: S | undefined,
): Configurable<Parts, S> {
  return {
    ...parts,
    settings,
    with: more => withSettings(parts, settings ? merged(settings, more) : more),
  };
}

/** Gives the parts of an entry `.with()`, starting with no settings. */
export function configurable<Parts extends object, S extends object>(parts: Parts): Configurable<Parts, S> {
  return withSettings<Parts, S>(parts, undefined);
}
