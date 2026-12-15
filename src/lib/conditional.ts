import type { Row } from "#lib/data-types.ts";
import { hasSelectedFacet } from "#lib/facets.ts";

export interface ConditionalRow {
  conditions: string[];
  value: unknown;
}

interface ConditionalGroup {
  paths: string[][];
  value: unknown;
}

export interface ConditionalLeaf {
  path: string[];
  value: unknown;
}

function conditionSegments(condition: string): string[] {
  const segments = condition
    .split(",")
    .map(part => part.trim())
    .filter(Boolean);
  return segments.length > 0 ? segments : ["default"];
}

export function conditionalPathKey(path: readonly string[]): string {
  return path.join("\u0000");
}

/** Flattens a nested condition map into every leaf and its condition path. */
export function conditionalLeaves(value: unknown): ConditionalLeaf[] {
  const leaves: ConditionalLeaf[] = [];
  collectConditionalLeaves(value, [], leaves);
  return leaves;
}

function collectConditionalLeaves(value: unknown, path: string[], leaves: ConditionalLeaf[]): void {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const [condition, item] of Object.entries(value)) {
      collectConditionalLeaves(item, [...path, ...conditionSegments(condition)], leaves);
    }
    return;
  }
  leaves.push({ path, value });
}

export function buildConditionalRows(value: Record<string, unknown>): ConditionalRow[] {
  const rows: ConditionalRow[] = [];
  collectConditionalRows(value, [], rows);
  return rows;
}

/** Merges rows that end in the same value so repeated values share one cell. */
export function groupConditionalRows(rows: ConditionalRow[]): ConditionalGroup[] {
  const groups = new Map<string, { paths: string[][]; value: unknown; seen: Set<string> }>();

  for (const row of rows) {
    const key = row.value === undefined ? "\u0000missing" : JSON.stringify(row.value);
    let group = groups.get(key);
    if (!group) {
      group = { paths: [], value: row.value, seen: new Set() };
      groups.set(key, group);
    }
    const pathKey = JSON.stringify(row.conditions);
    if (!group.seen.has(pathKey)) {
      group.seen.add(pathKey);
      group.paths.push(row.conditions);
    }
  }

  return [...groups.values()].map(group => ({ paths: group.paths, value: group.value }));
}

function collectConditionalRows(value: Record<string, unknown>, path: string[], rows: ConditionalRow[]): void {
  for (const [condition, item] of Object.entries(value)) {
    const nextPath = [...path, ...conditionSegments(condition)];
    if (item !== null && typeof item === "object" && !Array.isArray(item)) {
      collectConditionalRows(item as Record<string, unknown>, nextPath, rows);
    } else {
      rows.push({ conditions: nextPath, value: item });
    }
  }
}

/**
 * Keeps only the conditional branches whose values pass the active column filters,
 * matching what the table renders while "show all conditional values" is off.
 */
export function filterSelectedValues(
  row: Row,
  selected: Record<string, ReadonlySet<string>>,
  rangeFields?: ReadonlySet<string>,
): Row {
  if (Object.keys(selected).length === 0) return row;
  const next: Row = { ...row };
  for (const [key, values] of Object.entries(selected)) {
    if (!(key in next)) continue;
    const filtered = filterSelectedValue(next[key], key, values, rangeFields?.has(key) ?? false);
    if (filtered === undefined) delete next[key];
    else next[key] = filtered;
  }
  return next;
}

function filterSelectedValue(value: unknown, key: string, selected: ReadonlySet<string>, range: boolean): unknown {
  return filterConditionalValue(value, item => hasSelectedFacet(item, selected, range, key));
}

/** Walks a conditional map and keeps only leaves accepted by `keep`. */
export function filterConditionalValue(value: unknown, keep: (value: unknown) => boolean): unknown {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      const filtered = filterConditionalValue(child, keep);
      if (filtered !== undefined) result[key] = filtered;
    }
    return Object.keys(result).length > 0 ? result : undefined;
  }
  return keep(value) ? value : undefined;
}

/** Walks a conditional map and keeps only leaves whose condition path is accepted. */
export function filterConditionalPaths(
  value: unknown,
  keep: (path: readonly string[]) => boolean,
  path: string[] = [],
): unknown {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const result: Record<string, unknown> = {};
    for (const [condition, child] of Object.entries(value)) {
      const nextPath = [...path, ...conditionSegments(condition)];
      const filtered = filterConditionalPaths(child, keep, nextPath);
      if (filtered !== undefined) result[condition] = filtered;
    }
    return Object.keys(result).length > 0 ? result : undefined;
  }
  return keep(path) ? value : undefined;
}

/** Applies `keep` to every conditional field of a row. */
export function filterConditionalFields(
  row: Row,
  keys: Iterable<string>,
  keep: (key: string, value: unknown) => boolean,
): Row {
  const next: Row = { ...row };
  for (const key of keys) {
    const value = next[key];
    if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
    const filtered = filterConditionalValue(value, leaf => keep(key, leaf));
    if (filtered === undefined) delete next[key];
    else next[key] = filtered;
  }
  return next;
}
