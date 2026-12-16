import { formatNumber, t } from "#i18n/core.ts";
import { valueBadge } from "#lib/cell-fill.ts";
import { buildConditionalRows, type ConditionalRow } from "#lib/conditional.ts";
import type { FamilyMember, FieldInfo, Row } from "#lib/data-types.ts";
import { selectFamilyMembers } from "#lib/family-layout.ts";
import { placementLines } from "#lib/placement.ts";
import { rangeLabel, rangeOutcomes } from "#lib/range.ts";
import type { TableMetrics } from "#lib/table-metrics.ts";
import { arrayIconSet, valueIcon } from "#lib/value-icons.ts";
import { propertyValueLabel } from "#lib/value-labels.ts";

const ARRAY_CELL_MAX = 250;
// Placement terms are single unbreakable chips; the longest tag needs its own width.
const PLACEMENT_MAX = 360;
const CONDITION_EXTRA = 12;
const NAME_MIN_CH = 18;
const NAME_MAX_CH = 21;
// Entity names have no emoji slot and are shorter, so their column can be narrower.
export const ENTITY_NAME_MAX_CH = 16;
const TEXT_MAX_CH = 48;
const COLUMN_BUFFER = 4; // canvas and DOM text metrics differ by a few tenths of a pixel

type Measure = (text: string) => number;
type MemberFilter = (row: Row, member: FamilyMember) => boolean;
type LocalizeName = (id: string, fallback: string) => string;

function cellPadding(metrics: TableMetrics): number {
  return metrics.cellPadX * 2 + metrics.cellBorder;
}

function subcellPadding(metrics: TableMetrics): number {
  return metrics.subcellPadX * 2 + metrics.subcellBorder;
}

function valueText(value: unknown, fieldKey: string): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? t("common.yes") : t("common.no");
  if (typeof value === "number") return formatNumber(value);
  const text = String(value);
  return propertyValueLabel(fieldKey, text) ?? text;
}

function arrayItems(value: unknown[]): string[] {
  return value.map(item => (typeof item === "number" ? formatNumber(item) : String(item)));
}

function arrayWidth(items: string[], measure: Measure, metrics: TableMetrics): number {
  const padding = subcellPadding(metrics);
  let width = 0;
  for (const item of items) width += Math.min(measure(item) + padding, ARRAY_CELL_MAX);
  return width;
}

// Text arrays render as a vertical list: the column only needs the widest item.
// Member ids opt out of the cap: they identify the members and must never truncate.
function verticalArrayWidth(items: string[], measure: Measure, metrics: TableMetrics, uncapped = false): number {
  const padding = subcellPadding(metrics);
  let width = 0;
  for (const item of items) width = Math.max(width, measure(item) + padding);
  return uncapped ? width : Math.min(width, ARRAY_CELL_MAX);
}

// Chips add padding and gaps that plain text measurement does not see.
function placementWidth(value: unknown, measure: Measure, metrics: TableMetrics): number {
  const lines = placementLines(value);
  if (lines.length === 0) return measure("—") + subcellPadding(metrics);
  let width = 0;
  for (const line of lines) {
    width = Math.max(width, measure(line.text) + line.extra + subcellPadding(metrics));
  }
  return Math.min(width, PLACEMENT_MAX);
}

function conditionalValueWidth(
  value: unknown,
  fieldKey: string,
  measure: Measure,
  metrics: TableMetrics,
  range = false,
): number {
  if (range) {
    const ranges = rangeOutcomes(value);
    if (ranges) return measure(rangeLabel(ranges)) + subcellPadding(metrics);
  }
  if (fieldKey === "placementConditions") return placementWidth(value, measure, metrics);
  if (Array.isArray(value) && value.length > 0) {
    const items = arrayItems(value);
    const numeric = value.every(item => typeof item === "number");
    const icons = numeric || !arrayIconSet(fieldKey) ? 0 : value.length * metrics.blockEmoji;
    return (numeric ? arrayWidth(items, measure, metrics) : verticalArrayWidth(items, measure, metrics)) + icons;
  }
  // Badged values (booleans, rarity) render with their own padding, which must fit inside
  // the value cell on top of the cell padding.
  const badge = valueBadge(value, fieldKey);
  if (badge) {
    return Math.max(metrics.boolMinWidth, measure(badge.label) + metrics.boolPadX * 2) + subcellPadding(metrics);
  }
  const icon = typeof value === "string" && valueIcon(fieldKey, value) ? metrics.blockEmoji : 0;
  const mapColor = fieldKey === "mapColor" ? metrics.mapDotSize : 0;
  return measure(valueText(value, fieldKey)) + icon + mapColor + subcellPadding(metrics);
}

function conditionalWidth(
  value: Record<string, unknown>,
  field: FieldInfo,
  measure: Measure,
  metrics: TableMetrics,
): number {
  return conditionalRowWidth(
    conditionalColumnWidths(field, buildConditionalRows(value), measure, metrics),
    measure,
    metrics,
  );
}

export interface ConditionalColumnWidths {
  conditions: number[];
  value: number;
}

/** Content-based widths for a conditional value's condition and value columns. */
function conditionalColumnWidths(
  field: FieldInfo,
  rows: ConditionalRow[],
  measure: Measure,
  metrics: TableMetrics,
): ConditionalColumnWidths {
  const depth = Math.max(0, ...rows.map(row => row.conditions.length));
  const conditions = Array.from({ length: depth }, () => 0);
  let value = 0;

  for (const row of rows) {
    row.conditions.forEach((condition, index) => {
      conditions[index] = Math.max(conditions[index]!, measure(condition) + subcellPadding(metrics));
    });
    value = Math.max(value, conditionalValueWidth(row.value, field.key, measure, metrics, field.range));
  }

  return { conditions, value };
}

function conditionalRowWidth(widths: ConditionalColumnWidths, measure: Measure, metrics: TableMetrics): number {
  if (widths.conditions.length === 0) return measure("—") + cellPadding(metrics);
  return widths.conditions.reduce((sum, width) => sum + width, widths.value) + CONDITION_EXTRA;
}

/**
 * Each row's own condition and value widths, so every table reserves only what it renders
 * and a value cell hugs its family's content instead of taking the column's slack.
 */
export function conditionalWidthsByField(
  fields: FieldInfo[],
  rows: Row[],
  measure: Measure,
  metrics: TableMetrics,
  key: string,
  metricsKey: string,
): Record<string, Map<Row, ConditionalColumnWidths>> {
  const record: Record<string, Map<Row, ConditionalColumnWidths>> = {};
  for (const field of fields) {
    for (const row of rows) {
      if (!isTableConditionalValue(row[field.key], field, row)) continue;
      (record[field.key] ??= new Map()).set(
        row,
        cachedConditionalCellWidths(row, field, measure, metrics, key, metricsKey),
      );
    }
  }
  return record;
}

/** A conditional object that renders as a condition/value table inside the cell. */
function isTableConditionalValue(value: unknown, field: FieldInfo, row: Row): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    !row.family?.variantFields?.includes(field.key)
  );
}

function cellWidth(
  value: unknown,
  field: FieldInfo,
  row: Row,
  measure: Measure,
  metrics: TableMetrics,
  familyMembers?: FamilyMember[],
  localizeName?: LocalizeName,
): number {
  const padding = cellPadding(metrics);
  const variant = sharedVariantWidth(value, field, row, measure, metrics, familyMembers, localizeName);

  if (value === null || value === undefined) {
    const text = field.key === "placementConditions" && value === null ? t("common.unknown") : "—";
    return measure(text) + padding + variant;
  }
  if (typeof value === "boolean")
    return Math.max(metrics.boolMinWidth, measure(t("common.yes")) + metrics.boolPadX * 2) + padding + variant;
  if (typeof value === "number") return measure(formatNumber(value)) + padding + variant;
  if (field.range === true) {
    const ranges = rangeOutcomes(value);
    if (ranges) return measure(rangeLabel(ranges)) + padding + variant;
  }
  if (Array.isArray(value)) {
    if (field.key === "placementConditions") return placementWidth(value, measure, metrics);
    if (value.length === 0) return measure("—") + padding;
    const numeric = value.every(item => typeof item === "number");
    const items = arrayItems(value);
    if (!numeric) {
      const icons = arrayIconSet(field.key) ? value.length * metrics.blockEmoji : 0;
      return verticalArrayWidth(items, measure, metrics, field.key === "id") + icons;
    }
    return arrayWidth(items, measure, metrics);
  }
  if (typeof value === "object") return conditionalWidth(value as Record<string, unknown>, field, measure, metrics);

  const text = String(value);
  const label =
    field.key === "name" && typeof row.id === "string" && localizeName
      ? localizeName(row.id, text)
      : (propertyValueLabel(field.key, text) ?? text);
  const rarity =
    field.key === "rarity" ? Math.max(0, metrics.boolMinWidth - (measure(label) + metrics.boolPadX * 2)) : 0;
  const icon = valueIcon(field.key, text) ? metrics.blockEmoji : 0;
  const mapColor = field.key === "mapColor" ? metrics.mapDotSize : 0;
  const family = field.key === "name" && row.family ? metrics.familyIcon : 0;
  const emoji = field.emoji ? metrics.blockEmoji : 0;
  return measure(label) + rarity + icon + mapColor + family + emoji + padding + variant;
}

// Shared scalar values get a variant-name column only when a filtered family renders member names.
function sharedVariantWidth(
  value: unknown,
  field: FieldInfo,
  row: Row,
  measure: Measure,
  metrics: TableMetrics,
  familyMembers?: FamilyMember[],
  localizeName?: LocalizeName,
): number {
  if (!familyMembers || !row.family || field.key === "name" || field.key === "id") return 0;
  if (row.family.variantFields?.includes(field.key)) return 0;
  if (value !== null && typeof value === "object") return 0;

  let width = 0;
  for (const member of familyMembers) {
    const name = localizeName ? localizeName(member.id, member.name) : member.name;
    width = Math.max(width, measure(name));
  }
  return width + subcellPadding(metrics);
}

function labeledFamilyMembers(row: Row, memberFilter?: MemberFilter): FamilyMember[] | undefined {
  if (!row.family) return undefined;
  return selectFamilyMembers(row.family, memberFilter ? member => memberFilter(row, member) : undefined).labeled;
}

function headerWidth(field: FieldInfo, measure: Measure, metrics: TableMetrics): number {
  return measure(field.label) + metrics.headerOverhead;
}

/**
 * Widths for every visible column, measured from the full dataset so windowed
 * rows cannot change the grid tracks while scrolling.
 */
export function measureColumnWidths(
  fields: FieldInfo[],
  rows: Row[],
  measure: Measure,
  ch: number,
  metrics: TableMetrics,
  nameMaxCh = NAME_MAX_CH,
  localizeName?: LocalizeName,
): number[] {
  return fields.map(field => measureColumnWidth(field, rows, measure, ch, metrics, nameMaxCh, localizeName));
}

function finishWidth(field: FieldInfo, width: number, ch: number, nameMaxCh: number): number {
  const cap =
    field.key === "name"
      ? nameMaxCh * ch
      : field.conditional || field.kind === "object" || field.kind === "mixed"
        ? Infinity
        : TEXT_MAX_CH * ch;
  const min = field.key === "name" ? NAME_MIN_CH * ch : 0;
  return Math.ceil(Math.min(Math.max(width, min), cap)) + COLUMN_BUFFER;
}

function measureColumnWidth(
  field: FieldInfo,
  rows: Row[],
  measure: Measure,
  ch: number,
  metrics: TableMetrics,
  nameMaxCh: number,
  localizeName?: LocalizeName,
): number {
  let width = headerWidth(field, measure, metrics);
  for (const row of rows) {
    const value = row[field.key];
    if (isTableConditionalValue(value, field, row)) {
      width = Math.max(
        width,
        conditionalRowWidth(
          conditionalColumnWidths(field, buildConditionalRows(value as Record<string, unknown>), measure, metrics),
          measure,
          metrics,
        ),
      );
      continue;
    }
    width = Math.max(width, cellWidth(value, field, row, measure, metrics, labeledFamilyMembers(row), localizeName));
  }
  return finishWidth(field, width, ch, nameMaxCh);
}

interface RowWidthCache {
  key: string;
  metricsKey: string;
  ch: number;
  widths: Map<string, number>;
  conditional: Map<string, ConditionalColumnWidths>;
}

// Widths depend on the row's values, not on which rows happen to be filtered in.
const rowWidthCache = new WeakMap<Row, RowWidthCache>();
const headerWidthCache = new WeakMap<FieldInfo, { key: string; metricsKey: string; width: number }>();

function cachedHeaderWidth(
  field: FieldInfo,
  measure: Measure,
  metrics: TableMetrics,
  key: string,
  metricsKey: string,
): number {
  let cache = headerWidthCache.get(field);
  if (!cache || cache.key !== key || cache.metricsKey !== metricsKey) {
    cache = { key, metricsKey, width: headerWidth(field, measure, metrics) };
    headerWidthCache.set(field, cache);
  }
  return cache.width;
}

function cachedCellWidth(
  row: Row,
  field: FieldInfo,
  measure: Measure,
  ch: number,
  metrics: TableMetrics,
  key: string,
  metricsKey: string,
  familyMembers?: FamilyMember[],
  localizeName?: LocalizeName,
): number {
  let cache = rowWidthCache.get(row);
  if (!cache || cache.key !== key || cache.ch !== ch || cache.metricsKey !== metricsKey) {
    cache = { key, metricsKey, ch, widths: new Map(), conditional: new Map() };
    rowWidthCache.set(row, cache);
  }
  // A row can be measured both compact and with names as the member filter changes.
  const cacheKey = familyMembers
    ? `${field.key}\u0000${familyMembers.map(member => member.name).join("\u0000")}`
    : field.key;
  let width = cache.widths.get(cacheKey);
  if (width === undefined) {
    width = cellWidth(row[field.key], field, row, measure, metrics, familyMembers, localizeName);
    cache.widths.set(cacheKey, width);
  }
  return width;
}

function cachedConditionalCellWidths(
  row: Row,
  field: FieldInfo,
  measure: Measure,
  metrics: TableMetrics,
  key: string,
  metricsKey: string,
): ConditionalColumnWidths {
  let cache = rowWidthCache.get(row);
  if (!cache || cache.key !== key || cache.metricsKey !== metricsKey) {
    cache = { key, metricsKey, ch: 0, widths: new Map(), conditional: new Map() };
    rowWidthCache.set(row, cache);
  }
  let widths = cache.conditional.get(field.key);
  if (!widths) {
    widths = conditionalColumnWidths(
      field,
      buildConditionalRows(row[field.key] as Record<string, unknown>),
      measure,
      metrics,
    );
    cache.conditional.set(field.key, widths);
  }
  return widths;
}

/**
 * Widths are cached per row and field, so filtering to a new row set only measures
 * the rows it has not seen. `key` must change when the font changes.
 */
export function measureColumnWidthsCached(
  fields: FieldInfo[],
  rows: Row[],
  measure: Measure,
  ch: number,
  key: string,
  metrics: TableMetrics,
  memberFilter?: MemberFilter,
  nameMaxCh = NAME_MAX_CH,
  localizeName?: LocalizeName,
): number[] {
  const metricsKey = JSON.stringify(metrics);
  const familyMembers = new Map<Row, FamilyMember[] | undefined>();
  for (const row of rows) if (row.family) familyMembers.set(row, labeledFamilyMembers(row, memberFilter));
  return fields.map(field => {
    let width = cachedHeaderWidth(field, measure, metrics, key, metricsKey);
    for (const row of rows) {
      if (isTableConditionalValue(row[field.key], field, row)) {
        width = Math.max(
          width,
          conditionalRowWidth(
            cachedConditionalCellWidths(row, field, measure, metrics, key, metricsKey),
            measure,
            metrics,
          ),
        );
        continue;
      }
      width = Math.max(
        width,
        cachedCellWidth(row, field, measure, ch, metrics, key, metricsKey, familyMembers.get(row), localizeName),
      );
    }
    return finishWidth(field, width, ch, nameMaxCh);
  });
}
