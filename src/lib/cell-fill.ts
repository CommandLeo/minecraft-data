import { t } from "#i18n/core.ts";
import { propertyValueLabel } from "#lib/value-labels.ts";

interface ValueBadge {
  className: "cell-bool" | "cell-rarity";
  dataValue: string;
  label: string;
  /** Tone suffix for the whole-cell fill, so a colored badge always has a matching fill. */
  fill: string;
}

/** The badge a value is rendered as, or null when it is plain text. */
export function valueBadge(value: unknown, fieldKey: string): ValueBadge | null {
  if (typeof value === "boolean") {
    return {
      className: "cell-bool",
      dataValue: String(value),
      label: value ? t("common.yes") : t("common.no"),
      fill: String(value),
    };
  }
  if (fieldKey === "rarity" && typeof value === "string") {
    const rarity = value.toLowerCase();
    return {
      className: "cell-rarity",
      dataValue: rarity,
      label: propertyValueLabel(fieldKey, value) ?? value,
      fill: `rarity-${rarity}`,
    };
  }
  if (fieldKey === "sticky" && value === "partial") {
    return {
      className: "cell-bool",
      dataValue: "partial",
      label: propertyValueLabel(fieldKey, value) ?? value,
      fill: "partial",
    };
  }
  return null;
}

export function cellFillClass(value: unknown, fieldKey: string): string {
  const badge = valueBadge(value, fieldKey);
  return badge ? `cell-fill-${badge.fill}` : "";
}
