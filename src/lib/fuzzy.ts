import Fuse, { type FuseOptionKey } from "fuse.js";

const FUZZY_OPTIONS = {
  threshold: 0.38,
  ignoreLocation: true,
  includeScore: true,
  minMatchCharLength: 1,
};

/** A Fuse index over the given string keys, for incremental searches in small lists. */
export function createFuse<T>(items: readonly T[], keys: FuseOptionKey<T>[]): Fuse<T> {
  return new Fuse(items, { ...FUZZY_OPTIONS, keys });
}
