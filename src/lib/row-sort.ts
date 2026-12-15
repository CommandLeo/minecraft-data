import { getCollator } from "#i18n/core.ts";
import type { FieldInfo, Row } from "#lib/data-types.ts";
import { displayValue } from "#lib/query/evaluate.ts";
import { rangeOutcomes } from "#lib/range.ts";

const sortTextCache = new WeakMap<object, string>();

export function compareRows(rowA: { original: Row }, rowB: { original: Row }, columnId: string): number {
  const left = sortable(rowA.original[columnId]);
  const right = sortable(rowB.original[columnId]);

  if (left === null && right === null) return compareIds(rowIdentity(rowA.original), rowIdentity(rowB.original));
  if (left === null) return 1;
  if (right === null) return -1;
  if (typeof left === "number" && typeof right === "number")
    return left - right || compareIds(rowIdentity(rowA.original), rowIdentity(rowB.original));
  if (typeof left === "boolean" && typeof right === "boolean") {
    return Number(left) - Number(right) || compareIds(rowIdentity(rowA.original), rowIdentity(rowB.original));
  }

  return (
    getCollator().compare(String(left), String(right)) ||
    compareIds(rowIdentity(rowA.original), rowIdentity(rowB.original))
  );
}

/** Sorts range columns by their lower bound, then their upper bound. */
export function compareRangeRows(rowA: { original: Row }, rowB: { original: Row }, columnId: string): number {
  const left = bounds(rowA.original[columnId]);
  const right = bounds(rowB.original[columnId]);
  if (!left || !right) return compareRows(rowA, rowB, columnId);

  return (
    left.min - right.min || left.max - right.max || compareIds(rowIdentity(rowA.original), rowIdentity(rowB.original))
  );
}

function bounds(value: unknown): { min: number; max: number } | null {
  const ranges = rangeOutcomes(value);
  if (!ranges) return null;
  const first = ranges[0];
  const last = ranges[ranges.length - 1];
  if (!first || !last) return null;
  return { min: first[0], max: last[1] };
}

function rowIdentity(row: Row): string {
  return String(row.rowKey ?? row.id);
}

function compareIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sortable(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    let cached = sortTextCache.get(value);
    if (cached === undefined) {
      cached = value.map(item => String(item)).join(", ");
      sortTextCache.set(value, cached);
    }
    return cached;
  }
  if (typeof value === "object") {
    let cached = sortTextCache.get(value);
    if (cached === undefined) {
      cached = displayValue(value);
      sortTextCache.set(value, cached);
    }
    return cached;
  }
  return value as string | number | boolean;
}

export interface TableSort {
  id: string;
  desc: boolean;
}

/** Ascending, descending, then unsorted, like the table headers. */
export function nextTableSort(current: TableSort | null, id: string): TableSort | null {
  if (!current || current.id !== id) return { id, desc: false };
  if (!current.desc) return { id, desc: true };
  return null;
}

/** Sorts the rows for the table, keeping missing values last in both directions. */
export function sortTableRows(rows: readonly Row[], sort: TableSort | null, fields: readonly FieldInfo[]): Row[] {
  if (!sort) return [...rows];
  const field = fields.find(candidate => candidate.key === sort.id);
  if (!field) return [...rows];
  const compare = field.range ? compareRangeRows : compareRows;

  return rows.toSorted((left, right) => {
    const leftMissing = left[sort.id] === null || left[sort.id] === undefined;
    const rightMissing = right[sort.id] === null || right[sort.id] === undefined;
    if (leftMissing || rightMissing) {
      if (leftMissing && rightMissing) return compareRows({ original: left }, { original: right }, sort.id);
      return leftMissing ? 1 : -1;
    }
    const result = compare({ original: left }, { original: right }, sort.id);
    return sort.desc ? -result : result;
  });
}
