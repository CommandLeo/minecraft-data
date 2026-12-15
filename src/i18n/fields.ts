import { localeDefinition } from "#i18n/locales.ts";
import type { FieldOverride } from "#i18n/types.ts";
import type { Dataset, FieldInfo } from "#lib/data-types.ts";

function localizeField(dataset: Dataset, field: FieldInfo, locale: string): FieldInfo {
  const definition = localeDefinition(locale);
  // `field.key` is a runtime string, so the checked key type is widened only for this lookup.
  const overrides: Partial<Record<string, FieldOverride>> | undefined = definition.fields?.[dataset.name];
  const override = overrides?.[field.key];
  return {
    ...field,
    group: definition.fieldGroups[field.group] ?? field.group,
    label: override?.label ?? field.label,
    description: override?.description ?? field.description,
  };
}

/** A display copy of the dataset with translated field metadata and a fresh facet cache. */
export function localizeDataset(dataset: Dataset, locale: string): Dataset {
  return {
    ...dataset,
    fields: dataset.fields.map(field => localizeField(dataset, field, locale)),
    facets: new Map(),
  };
}
