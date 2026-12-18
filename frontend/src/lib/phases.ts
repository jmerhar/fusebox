/**
 * A supply link's phase map, as the API stores it: each of the site's phase names as the fed
 * side prints them, to the supply's phase. No map means each phase arrives as itself. A map
 * is always a permutation of the three names, which the editor keeps by swapping.
 */

export type PhaseMap = Record<string, string> | null;

/** The supply's phase that arrives on `own`. */
export function supplied(map: PhaseMap, own: string): string {
  return map?.[own] ?? own;
}

/**
 * `map` with `own` fed by the supply's `theirs`. The phase that `theirs` fed before takes the
 * one `own` had, so the map stays a permutation; a map that ends with every phase as itself
 * is no map.
 */
export function assign(map: PhaseMap, names: readonly string[], own: string, theirs: string): PhaseMap {
  const next = Object.fromEntries(names.map((name) => [name, supplied(map, name)]));
  const other = names.find((name) => next[name] === theirs)!;
  next[other] = next[own]!;
  next[own] = theirs;
  return names.every((name) => next[name] === name) ? null : next;
}
