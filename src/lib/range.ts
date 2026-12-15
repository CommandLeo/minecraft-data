import { formatNumber } from "#i18n/core.ts";
import type { QueryOp } from "#lib/query/types.ts";

/** One inclusive `[min, max]` interval. */
type NumericRange = readonly [number, number];

/** Sorted, merged intervals a numeric set can produce. */
export type NumericRanges = readonly NumericRange[];

/** One outcome of a random numeric value: an exact number or a continuous interval. */
type RangeMember = number | NumericRange;

/**
 * A range field value. An array is always a union of outcomes: numbers are exact values and
 * `[min, max]` members are intervals. A continuous interval is therefore `[[min, max]]`;
 * a bare `[a, b]` is two exact values.
 */
type RangeSet = readonly RangeMember[];

/** A single inclusive interval, not a numeric set. */
export function isRangeTuple(value: unknown): value is NumericRange {
  return Array.isArray(value) && value.length === 2 && typeof value[0] === "number" && typeof value[1] === "number";
}

/** A non-empty union of exact values and intervals. */
export function isRangeSet(value: unknown): value is RangeSet {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(member => {
      if (typeof member === "number") return Number.isFinite(member);
      return isRangeTuple(member) && Number.isFinite(member[0]) && Number.isFinite(member[1]) && member[0] <= member[1];
    })
  );
}

/** Whether a field declared with `range: true` holds a numeric set rather than a plain number. */
export function isRangeValue(range: boolean | undefined, value: unknown): value is RangeSet {
  return range === true && isRangeSet(value);
}

/** Normalizes a number or a numeric set to sorted, merged intervals. */
export function rangeOutcomes(value: unknown): NumericRanges | null {
  if (typeof value === "number") return Number.isFinite(value) ? [[value, value]] : null;
  if (!isRangeSet(value)) return null;

  const intervals = value
    .map(member => (typeof member === "number" ? [member, member] : [member[0], member[1]]) as [number, number])
    .toSorted((left, right) => left[0] - right[0] || left[1] - right[1]);

  const merged: [number, number][] = [];
  for (const [min, max] of intervals) {
    const last = merged[merged.length - 1];
    if (last && min <= last[1]) last[1] = Math.max(last[1], max);
    else merged.push([min, max]);
  }
  return merged;
}

/** Displays a numeric set, collapsing exact values to plain numbers. */
export function rangeLabel(value: unknown): string {
  const ranges = rangeOutcomes(value);
  if (!ranges) return "";
  return ranges
    .map(([min, max]) => (min === max ? formatNumber(min) : `${formatNumber(min)}–${formatNumber(max)}`))
    .join(", ");
}

/** A stable key for a numeric set, e.g. `r:15:30` or `r:20:20|40:100`. */
export function rangeKey(value: unknown): string {
  const ranges = rangeOutcomes(value);
  if (!ranges) return "";
  return `r:${ranges.map(([min, max]) => `${min}:${max}`).join("|")}`;
}

/**
 * Whether a numeric set satisfies a comparison. Inequality comparisons ask whether at least one
 * possible value satisfies them; to require every value, combine with NOT of the opposite, such
 * as `field >= 50 AND NOT field < 50`.
 */
export function compareRangeSet(ranges: NumericRanges, op: QueryOp, target: number): boolean {
  const first = ranges[0];
  const last = ranges[ranges.length - 1];
  if (!first || !last) return false;

  switch (op) {
    case "=":
      return ranges.some(([min, max]) => min <= target && target <= max);
    case "!=":
      return !ranges.some(([min, max]) => min <= target && target <= max);
    case ">":
      return last[1] > target;
    case ">=":
      return last[1] >= target;
    case "<":
      return first[0] < target;
    case "<=":
      return first[0] <= target;
    case "~":
    case "!~":
      return false;
  }
}
