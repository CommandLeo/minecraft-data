import type { DatasetFieldKey } from "#data/fields.ts";
import { getLocale } from "#i18n/core.ts";
import { localeDefinition } from "#i18n/locales.ts";

type LabelField = DatasetFieldKey<"blocks"> | DatasetFieldKey<"items"> | DatasetFieldKey<"entities">;

/** Fields whose display text falls back to the title-cased id with underscores as spaces. */
const LABEL_FIELDS = new Set<LabelField>([
  "rarity",
  "sticky",
  "soundType",
  "instrument",
  "pushReaction",
  "redstoneReaction",
  "pathType",
  "contactDamageType",
  "mapColor",
  "sulfurCubeArchetype",
  "mobCategory",
  "outerCollisionSide",
  "collisionSide",
  "redirectsRedstoneDust",
]);

const EN_LABEL_OVERRIDES: Partial<Record<LabelField, Record<string, string>>> = {
  instrument: { basedrum: "Bass Drum" },
};

function isLabelField(fieldKey: string): fieldKey is LabelField {
  return LABEL_FIELDS.has(fieldKey as LabelField);
}

function titleCase(text: string): string {
  return text.replace(/(^|\s)\S/g, match => match.toUpperCase());
}

export function propertyValueLabel(fieldKey: string, value: string): string | undefined {
  if (!isLabelField(fieldKey)) return undefined;
  const lower = value.toLowerCase();
  const values = localeDefinition(getLocale()).values;
  const translated = values?.[fieldKey]?.[lower] ?? values?.["*"]?.[lower];
  if (translated) return translated;
  const override = EN_LABEL_OVERRIDES[fieldKey]?.[lower];
  if (override) return override;
  const text = fieldKey === "mapColor" ? lower.replace(/^color_/, "") : lower;
  return titleCase(text.replaceAll("_", " "));
}
