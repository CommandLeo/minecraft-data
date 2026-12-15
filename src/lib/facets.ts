import { getCollator, t } from "#i18n/core.ts";
import type { Dataset, Facet, FacetValue, FieldInfo, Row } from "#lib/data-types.ts";
import { placementTermLabels } from "#lib/placement.ts";
import { displayValue } from "#lib/query/evaluate.ts";
import { isRangeSet, rangeKey, rangeLabel, rangeOutcomes, type NumericRanges } from "#lib/range.ts";
import { propertyValueLabel } from "#lib/value-labels.ts";

export const BLANK_KEY = "\u0000blank";

function facetKey(value: unknown, range = false): string {
  if (value === null || value === undefined) return BLANK_KEY;
  if (range && isRangeSet(value)) {
    const key = rangeKey(value);
    if (key) return key;
  }
  if (typeof value === "number") return `n:${value}`;
  if (typeof value === "boolean") return `b:${value}`;
  return `s:${value}`;
}

export function facetLeaves(value: unknown, range = false, fieldKey?: string): unknown[] {
  if (fieldKey === "placementConditions") {
    const labels = placementTermLabels(value);
    return labels.length > 0 ? labels : [null];
  }
  const leaves: unknown[] = [];
  collectLeaves(value, leaves, range);
  return leaves.length > 0 ? leaves : [null];
}

function collectLeaves(value: unknown, leaves: unknown[], range: boolean): void {
  if (range && isRangeSet(value)) {
    leaves.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectLeaves(item, leaves, range);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) collectLeaves(item, leaves, range);
    return;
  }
  leaves.push(value);
}

export function hasSelectedFacet(
  value: unknown,
  selected: ReadonlySet<string> | undefined,
  range = false,
  fieldKey?: string,
): boolean {
  if (!selected) return true;
  if (fieldKey === "placementConditions") {
    const labels = placementTermLabels(value);
    if (labels.length === 0) return selected.has(facetKey(null, range));
    return labels.some(item => selected.has(facetKey(item, range)));
  }

  const matched = matchFacet(value, selected, range);
  return matched === true || (matched === null && selected.has(facetKey(null, range)));
}

/** True when a leaf matches, false when leaves exist but none match, null when there are no leaves. */
function matchFacet(value: unknown, selected: ReadonlySet<string>, range: boolean): boolean | null {
  if (range && isRangeSet(value)) return selected.has(facetKey(value, range));
  if (Array.isArray(value)) return matchLeaves(value, selected, range);
  if (value !== null && typeof value === "object") return matchLeaves(Object.values(value), selected, range);
  return selected.has(facetKey(value, range));
}

function matchLeaves(values: readonly unknown[], selected: ReadonlySet<string>, range: boolean): boolean | null {
  let sawLeaf = false;
  for (const value of values) {
    const matched = matchFacet(value, selected, range);
    if (matched === true) return true;
    if (matched === false) sawLeaf = true;
  }
  return sawLeaf ? false : null;
}

function facetLabel(value: unknown, fieldKey: string): string {
  if (value === null || value === undefined) return t("facet.blank");
  if (typeof value === "boolean") return value ? t("common.yes") : t("common.no");
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return propertyValueLabel(fieldKey, value) ?? value;
  return displayValue(value);
}

export function buildFacet(rows: Row[], field: FieldInfo): Facet {
  const counts = new Map<string, { value: string | number | boolean | null; ranges?: NumericRanges; count: number }>();

  for (const row of rows) {
    const seen = new Set<string>();
    for (const item of facetLeaves(row[field.key], field.range, field.key)) {
      const key = facetKey(item, field.range);
      if (seen.has(key)) continue;
      seen.add(key);
      const existing = counts.get(key);
      if (existing) {
        existing.count++;
        continue;
      }
      if (field.range && isRangeSet(item)) {
        const ranges = rangeOutcomes(item);
        if (ranges) counts.set(key, { value: null, ranges, count: 1 });
        continue;
      }
      counts.set(key, { value: item as string | number | boolean | null, count: 1 });
    }
  }

  const values: FacetValue[] = [...counts.entries()].map(([key, entry]) => {
    const value: FacetValue = {
      key,
      value: entry.value,
      label: entry.ranges ? rangeLabel(entry.ranges) : facetLabel(entry.value, field.key),
      count: entry.count,
    };
    if (entry.ranges) value.ranges = entry.ranges;
    return value;
  });

  const sorted = values.toSorted((a, b) => {
    if (a.key === BLANK_KEY) return 1;
    if (b.key === BLANK_KEY) return -1;
    const left = a.ranges ? a.ranges[0]?.[0] : a.value;
    const right = b.ranges ? b.ranges[0]?.[0] : b.value;
    if (typeof left === "number" && typeof right === "number") return left - right;
    if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
    return getCollator().compare(a.label, b.label);
  });

  return { values: sorted };
}

export function getFacet(dataset: Dataset, field: FieldInfo): Facet {
  let facet = dataset.facets.get(field.key);
  if (!facet) {
    facet = buildFacet(dataset.rows, field);
    dataset.facets.set(field.key, facet);
  }
  return facet;
}
