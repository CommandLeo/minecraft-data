import type { Dataset, FieldInfo } from "#lib/data-types.ts";
import { getFacet } from "#lib/facets.ts";
import { normalizeId, normalizeValueText, valueMatchTexts } from "#lib/query/support.ts";
import type { QueryValue } from "#lib/query/types.ts";

/** Whether the field's facet holds this exact value; numbers are left to range comparisons. */
export function fieldValueExists(dataset: Dataset, field: FieldInfo, value: QueryValue): boolean {
  if (value === null || typeof value === "number") return true;
  if (typeof value === "string" && field.literals?.some(item => item.toLowerCase() === value.toLowerCase()))
    return true;
  if (field.kind === "boolean" || field.kind === "number") return true;
  return hasFacetValue(dataset, field, value);
}

export function hasFacetValue(dataset: Dataset, field: FieldInfo, value: string | boolean): boolean {
  const text = String(value);
  if (field.key === "id") {
    const needle = normalizeId(text);
    return getFacet(dataset, field).values.some(
      item => item.value !== null && normalizeId(String(item.value)) === needle,
    );
  }
  const needle = normalizeValueText(text);
  return getFacet(dataset, field).values.some(
    item => item.value !== null && valueMatchTexts(field.key, String(item.value)).includes(needle),
  );
}
