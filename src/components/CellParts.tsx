import type { CSSProperties } from "react";

import { BlockEmoji } from "#components/BlockEmoji.tsx";
import { PlacementConditions } from "#components/PlacementConditions.tsx";
import { useValueEmojiSets } from "#components/TagBlocksContext.tsx";
import { formatNumber } from "#i18n/core.ts";
import { useI18n } from "#i18n/index.tsx";
import { valueBadge } from "#lib/cell-fill.ts";
import { lookupMapColor } from "#lib/map-colors.ts";
import { displayValue } from "#lib/query/evaluate.ts";
import { isRangeValue, rangeLabel } from "#lib/range.ts";
import { arrayIconSet, valueIcon } from "#lib/value-icons.ts";
import { propertyValueLabel } from "#lib/value-labels.ts";

export type MapColors = Record<string, string>;

export function ArrayCells({ items, numeric, fieldKey }: { items: string[]; numeric: boolean; fieldKey: string }) {
  const emojiSets = useValueEmojiSets();
  const iconSet = arrayIconSet(fieldKey);
  return (
    <span className={`array-cells${numeric ? " is-numeric" : " is-vertical"}`}>
      {items.map((item, index) => {
        const icon = iconSet ? emojiSets[iconSet][item] : undefined;
        return (
          <span className="array-cell" key={`${item}-${index}`}>
            {icon && <BlockEmoji src={icon} />}
            <span className="array-cell-text">{item}</span>
          </span>
        );
      })}
    </span>
  );
}

/** A scalar value with its decoration icon in front; plain text when it has none. */
export function ValueWithIcon({ value, fieldKey }: { value: string; fieldKey: string }) {
  const emojiSets = useValueEmojiSets();
  const icon = valueIcon(fieldKey, value);
  const src = icon ? emojiSets[icon.set][icon.id] : undefined;
  const label = propertyValueLabel(fieldKey, value) ?? value;
  if (!src) return <>{label}</>;
  return (
    <span className="cell-icon-text">
      <BlockEmoji src={src} />
      {label}
    </span>
  );
}

export function MapColor({ value, mapColors }: { value: string; mapColors: MapColors }) {
  const color = lookupMapColor(mapColors, value);
  const label = propertyValueLabel("mapColor", value) ?? value;
  return (
    <span className="cell-map-color">
      {color && <span className="map-color-dot" style={{ "--map-color": color } as CSSProperties} aria-hidden="true" />}
      {label}
    </span>
  );
}

export function ConditionLabel({ condition }: { condition: string }) {
  const equals = condition.indexOf("=");
  const value = equals >= 0 ? condition.slice(equals + 1) : undefined;
  const bool = value === "true" || value === "false" ? value : undefined;
  if (!bool) return <span className="conditional-condition">{condition}</span>;
  return (
    <span className="conditional-condition">
      {condition.slice(0, equals + 1)}
      <span className="condition-bool" data-bool={bool}>
        {value}
      </span>
    </span>
  );
}

export function ConditionalValueView({
  value,
  fieldKey,
  range,
  mapColors,
}: {
  value: unknown;
  fieldKey: string;
  range?: boolean;
  mapColors: MapColors;
}) {
  useI18n();
  if (value === null || value === undefined) return <span className="cell-missing">—</span>;
  if (isRangeValue(range, value)) return <span className="cell-range">{rangeLabel(value)}</span>;
  const badge = valueBadge(value, fieldKey);
  if (badge) {
    return (
      <span className={badge.className} data-value={badge.dataValue}>
        {badge.label}
      </span>
    );
  }
  if (typeof value === "number") return formatNumber(value);
  if (Array.isArray(value)) {
    if (fieldKey === "placementConditions") return <PlacementConditions value={value} />;
    if (value.length === 0) return <span className="cell-missing">—</span>;
    const numeric = value.every((item): item is number => typeof item === "number");
    const items = value.map(item => (numeric ? formatNumber(item) : displayValue(item)));
    return <ArrayCells items={items} numeric={numeric} fieldKey={fieldKey} />;
  }
  if (fieldKey === "mapColor" && typeof value === "string") return <MapColor value={value} mapColors={mapColors} />;
  return <ValueWithIcon value={String(value)} fieldKey={fieldKey} />;
}
