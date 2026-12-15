import { t } from "#i18n/core.ts";
import type { FieldInfo, Row } from "#lib/data-types.ts";
import { hasSelectedFacet } from "#lib/facets.ts";
import { walkQuery, type QueryNode } from "#lib/query/types.ts";

export const AUTO_COLUMNS = "auto";

/** Field keys referenced by a query, in first-mention order. */
export function queryFieldKeys(node: QueryNode | null): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  walkQuery(node, item => {
    if ((item.type !== "compare" && item.type !== "in") || seen.has(item.field)) return;
    seen.add(item.field);
    keys.push(item.field);
  });
  return keys;
}

export interface ColumnFilter {
  type: "values";
  selected: string[];
}

export type FilterState = Record<string, ColumnFilter>;

export interface CompiledFilter {
  field: FieldInfo;
  selected: Set<string>;
}

export function compileFilters(filters: FilterState, fields: Map<string, FieldInfo>): CompiledFilter[] {
  const compiled: CompiledFilter[] = [];
  for (const [key, filter] of Object.entries(filters)) {
    const field = fields.get(key);
    if (!field) continue;
    compiled.push({ field, selected: new Set(filter.selected) });
  }
  return compiled;
}

export function matchesCompiledFilters(row: Row, filters: CompiledFilter[]): boolean {
  for (const { field, selected } of filters) {
    if (selected.size === 0) return false;
    if (!hasSelectedFacet(row[field.key], selected, field.range, field.key)) return false;
  }
  return true;
}

export function isEmptyFilter(filter: ColumnFilter | undefined): boolean {
  return !filter;
}

export function filterSummary(filter: ColumnFilter): string {
  return filter.selected.length === 0 ? t("filter.none") : t("filter.selected", { count: filter.selected.length });
}

/** Active filters as facet sets, or undefined while hidden conditional branches stay searchable. */
export function conditionalFilterSets(
  filters: FilterState,
  showAllConditionalValues: boolean,
): Record<string, ReadonlySet<string>> | undefined {
  if (showAllConditionalValues) return undefined;
  return Object.fromEntries(Object.entries(filters).map(([key, filter]) => [key, new Set(filter.selected)])) as Record<
    string,
    ReadonlySet<string>
  >;
}

export function defaultVisibility(fields: FieldInfo[]): Record<string, boolean> {
  return Object.fromEntries(fields.map(field => [field.key, field.key === "name" || field.defaultOrder !== undefined]));
}

function defaultVisibleKeys(fields: FieldInfo[]): string[] {
  return fields
    .filter(field => field.key === "name" || field.defaultOrder !== undefined)
    .toSorted((a, b) => (a.defaultOrder ?? -1) - (b.defaultOrder ?? -1))
    .map(field => field.key);
}

interface ColumnSelection {
  visibility: Record<string, boolean>;
  order: string[];
}

/** Visible column keys in display order, or undefined while the selection is the default. */
export function encodeColumns(
  fields: FieldInfo[],
  visibility: Record<string, boolean>,
  order: string[],
): string | undefined {
  const visible = orderedFields(fields, order)
    .filter(field => visibility[field.key] !== false)
    .map(field => field.key);
  const defaults = defaultVisibleKeys(fields);
  const isDefault = visible.length === defaults.length && visible.every((key, index) => key === defaults[index]);
  return isDefault ? undefined : visible.join(" ");
}

export function decodeColumns(fields: FieldInfo[], encoded: string | undefined): ColumnSelection {
  const keys = fields.map(field => field.key);
  const known = new Set(keys);
  const visible: string[] = [];
  const seen = new Set<string>();
  for (const key of encoded?.split(" ") ?? []) {
    if (known.has(key) && !seen.has(key)) {
      seen.add(key);
      visible.push(key);
    }
  }
  const chosen = visible.length > 0 ? visible : defaultVisibleKeys(fields);
  const chosenKeys = new Set(chosen);
  if (!chosenKeys.has("name")) {
    chosen.unshift("name");
    chosenKeys.add("name");
  }
  const visibility = Object.fromEntries(keys.map(key => [key, chosenKeys.has(key)]));
  return { visibility, order: orderedFields(fields, chosen).map(field => field.key) };
}

export function orderedFields(fields: FieldInfo[], order: string[]): FieldInfo[] {
  const byKey = new Map(fields.map(field => [field.key, field]));
  const ordered = new Set(order);
  const result: FieldInfo[] = [];
  for (const key of order) {
    const field = byKey.get(key);
    if (field) result.push(field);
  }
  for (const field of fields) {
    if (!ordered.has(field.key)) result.push(field);
  }
  return result;
}

/** Column order with newly shown fields moved past the columns that were already visible. */
export function appendShownFields(
  fields: FieldInfo[],
  order: string[],
  wasVisible: Record<string, boolean>,
  visible: Record<string, boolean>,
): string[] {
  const shown = new Set(fields.filter(field => visible[field.key] && !wasVisible[field.key]).map(field => field.key));
  if (shown.size === 0) return order;
  return [...order.filter(key => !shown.has(key)), ...shown];
}

export function buildFieldMap(fields: FieldInfo[]): Map<string, FieldInfo> {
  return new Map(fields.map(field => [field.key, field]));
}

export const MAX_FILTERS_LENGTH = 8000;

/** Active filters as a URL-safe JSON object, or undefined when there are none. */
export function encodeFilters(filters: FilterState): string | undefined {
  const entries = Object.entries(filters).filter(([, filter]) => filter !== undefined);
  if (entries.length === 0) return undefined;
  return JSON.stringify(Object.fromEntries(entries.map(([key, filter]) => [key, filter.selected])));
}

/** Reads filters from the URL, keeping only known fields and string values. */
export function decodeFilters(fields: readonly FieldInfo[], encoded: string | undefined): FilterState {
  if (!encoded || encoded.length > MAX_FILTERS_LENGTH) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(encoded);
  } catch {
    return {};
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const known = new Set(fields.map(field => field.key));
  const filters: FilterState = {};
  for (const [key, selected] of Object.entries(parsed as Record<string, unknown>)) {
    if (!known.has(key) || !Array.isArray(selected)) continue;
    const values = selected.filter((value): value is string => typeof value === "string");
    filters[key] = { type: "values", selected: [...new Set(values)] };
  }
  return filters;
}
