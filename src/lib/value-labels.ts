import { t, type MessageKey } from "#i18n/core.ts";

/** Enum-like property values that have a display label distinct from the query value. */
const VALUE_KEYS: Record<string, Record<string, MessageKey>> = {
  rarity: {
    common: "value.rarity.common",
    uncommon: "value.rarity.uncommon",
    rare: "value.rarity.rare",
    epic: "value.rarity.epic",
  },
};

/** Id-like fields whose display text is the value title-cased with underscores as spaces. */
const ID_LABEL_FIELDS = new Set([
  "soundType",
  "instrument",
  "pushReaction",
  "redstoneReaction",
  "pathType",
  "contactDamageType",
  "mapColor",
  "sulfurCubeArchetype",
  "mobCategory",
]);

const ID_LABEL_OVERRIDES: Record<string, Record<string, string>> = {
  instrument: { basedrum: "Bass Drum" },
  pushReaction: { immoveable: "Immovable" },
};

function titleCase(text: string): string {
  return text.replace(/(^|\s)(\S)/g, (_, space: string, char: string) => `${space}${char.toUpperCase()}`);
}

export function propertyValueLabel(fieldKey: string, value: string): string | undefined {
  const lower = value.toLowerCase();
  const key = VALUE_KEYS[fieldKey]?.[lower];
  if (key) return t(key);
  if (!ID_LABEL_FIELDS.has(fieldKey)) return undefined;
  const override = ID_LABEL_OVERRIDES[fieldKey]?.[lower];
  if (override) return override;
  const text = fieldKey === "mapColor" ? lower.replace(/^color_/, "") : lower;
  return titleCase(text.replaceAll("_", " "));
}
