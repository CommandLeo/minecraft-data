import { HoverCard } from "@ark-ui/react/hover-card";
import { Portal } from "@ark-ui/react/portal";
import { Info } from "lucide-react";
import { Fragment, memo, useEffect, useMemo, useState } from "react";

import { BlockEmoji } from "#components/BlockEmoji.tsx";
import {
  ArrayCells,
  ConditionLabel,
  ConditionalValueView,
  MapColor,
  ValueWithIcon,
  type MapColors,
} from "#components/CellParts.tsx";
import { MemberList } from "#components/MemberList.tsx";
import { useNameLookup } from "#components/NameMapsContext.tsx";
import { PlacementConditions } from "#components/PlacementConditions.tsx";
import { useEmojis } from "#components/TagBlocksContext.tsx";
import { formatNumber } from "#i18n/core.ts";
import { useI18n } from "#i18n/index.tsx";
import { cellFillClass, valueBadge } from "#lib/cell-fill.ts";
import { buildConditionalRows, groupConditionalRows } from "#lib/conditional.ts";
import type { FamilyInfo, FieldInfo } from "#lib/data-types.ts";
import { hasSelectedFacet } from "#lib/facets.ts";
import { localizedName } from "#lib/names.ts";
import { isRangeValue, rangeLabel } from "#lib/range.ts";

// Memoized: enabling columns or re-measuring widths leaves every existing cell's props
// untouched, so only the new/changed cells re-render instead of the whole row.
export const CellValue = memo(function CellValue({
  value,
  field,
  mapColors,
  family,
  emojis,
  rowId,
  selected,
  fillCellBackground,
  conditionWidths,
  valueWidth,
}: {
  value: unknown;
  field: FieldInfo;
  mapColors: MapColors;
  family?: FamilyInfo;
  emojis: Record<string, string>;
  rowId?: string;
  selected?: ReadonlySet<string>;
  fillCellBackground: boolean;
  conditionWidths?: number[];
  valueWidth?: number;
}) {
  const { t } = useI18n();
  const { dataset, names } = useNameLookup();
  if (value === null || value === undefined) {
    if (value === null && field.key === "placementConditions")
      return <span className="cell-missing">{t("common.unknown")}</span>;
    return <span className="cell-missing">—</span>;
  }

  const badge = valueBadge(value, field.key);
  if (badge) {
    return (
      <span className={badge.className} data-value={badge.dataValue}>
        {badge.label}
      </span>
    );
  }

  if (typeof value === "number") {
    return <span className="cell-number">{formatNumber(value)}</span>;
  }

  if (isRangeValue(field.range, value)) {
    return <span className="cell-range">{rangeLabel(value)}</span>;
  }

  if (Array.isArray(value)) {
    if (field.key === "placementConditions") return <PlacementConditions value={value} />;
    if (value.length === 0) return <span className="cell-missing">—</span>;
    const numeric = value.every((item): item is number => typeof item === "number");
    const items = value.map(item => (numeric ? formatNumber(item) : String(item)));
    return <ArrayCells items={items} numeric={numeric} fieldKey={field.key} />;
  }

  if (typeof value === "object") {
    return (
      <span className="conditional-values">
        <ConditionalTable
          value={value as Record<string, unknown>}
          fieldKey={field.key}
          range={field.range}
          mapColors={mapColors}
          selected={selected}
          fillCellBackground={fillCellBackground}
          conditionWidths={conditionWidths}
          valueWidth={valueWidth}
        />
      </span>
    );
  }

  if (field.key === "name") {
    const label = rowId ? localizedName(dataset, rowId, names, String(value)) : String(value);
    return (
      <span className={`cell-name${field.emoji ? " has-emoji" : ""}`}>
        {field.emoji &&
          (family ? (
            <FamilyEmoji family={family} emojis={emojis} />
          ) : (
            <BlockEmoji src={rowId ? emojis[rowId] : undefined} />
          ))}
        {label}
        {family && <FamilyInfoTrigger family={family} />}
      </span>
    );
  }
  if (field.key === "id") return <span className="cell-mono">{String(value)}</span>;
  if (field.key === "mapColor" && typeof value === "string") {
    return <MapColor value={value} mapColors={mapColors} />;
  }

  return (
    <span className="cell-text">
      <ValueWithIcon value={String(value)} fieldKey={field.key} />
    </span>
  );
});

const FAMILY_EMOJI_INTERVAL = 4000;

function FamilyEmoji({ family, emojis }: { family: FamilyInfo; emojis: Record<string, string> }) {
  const sources = useMemo(
    () => family.members.map(member => emojis[member.id]).filter((src): src is string => Boolean(src)),
    [emojis, family.members],
  );
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (sources.length < 2) return;
    const timer = window.setInterval(() => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      setIndex(current => (current + 1) % sources.length);
    }, FAMILY_EMOJI_INTERVAL);
    return () => window.clearInterval(timer);
  }, [sources]);

  return <BlockEmoji src={sources[index % Math.max(1, sources.length)]} />;
}

function FamilyInfoTrigger({ family }: { family: FamilyInfo }) {
  const { t } = useI18n();
  const emojis = useEmojis();
  return (
    <HoverCard.Root
      lazyMount
      unmountOnExit
      openDelay={150}
      closeDelay={100}
      positioning={{ placement: "bottom-start", strategy: "fixed" }}
    >
      <HoverCard.Trigger
        type="button"
        className="family-info"
        aria-label={t("family.showAll", { count: family.members.length, label: family.label })}
      >
        <Info size={12} />
      </HoverCard.Trigger>
      <Portal>
        <HoverCard.Positioner className="popover-positioner">
          <HoverCard.Content className="hover-card family-card">
            <div className="family-card-head">
              {t("family.heading", { label: family.label, count: family.members.length })}
            </div>
            <MemberList members={family.members} emojis={emojis} />
          </HoverCard.Content>
        </HoverCard.Positioner>
      </Portal>
    </HoverCard.Root>
  );
}

interface ConditionalValueProps {
  value: Record<string, unknown>;
  fieldKey: string;
  range?: boolean;
  mapColors: MapColors;
  selected?: ReadonlySet<string>;
  fillCellBackground: boolean;
  conditionWidths?: number[];
  valueWidth?: number;
}

function ConditionalTable({
  value,
  fieldKey,
  range,
  mapColors,
  selected,
  fillCellBackground,
  conditionWidths,
  valueWidth,
}: ConditionalValueProps) {
  const rows = buildConditionalRows(value).filter(row => hasSelectedFacet(row.value, selected, range, fieldKey));
  if (rows.length === 0) return <span className="cell-missing">—</span>;

  // The field-wide condition split from the width measurement keeps every cell's condition
  // columns identical, so the borders line up across stacked rows; the value hugs its content.
  const depth = conditionWidths ? conditionWidths.length : Math.max(...rows.map(row => row.conditions.length));
  const groups = groupConditionalRows(rows);
  // With a pinned value width the last condition column has no fixed width and absorbs the
  // column's slack, so the condition cells widen instead of the value cell.
  const flexibleConditionIndex = valueWidth !== undefined ? depth - 1 : -1;

  return (
    <table className="conditional-table" style={conditionWidths ? { tableLayout: "fixed" } : undefined}>
      {conditionWidths && (
        <colgroup>
          {conditionWidths.map((width, index) => (
            <col key={index} style={index === flexibleConditionIndex ? undefined : { width: `${width}px` }} />
          ))}
          {valueWidth !== undefined && <col style={{ width: `${valueWidth}px` }} />}
        </colgroup>
      )}
      <tbody>
        {groups.map((group, groupIndex) => (
          <Fragment key={groupIndex}>
            {group.paths.map((path, pathIndex) => (
              <tr key={pathIndex}>
                {renderConditionPath(path, depth)}
                {pathIndex === 0 && (
                  <td
                    rowSpan={group.paths.length}
                    className={
                      [
                        Array.isArray(group.value) && group.value.length > 0 && !isRangeValue(range, group.value)
                          ? "conditional-array-cell"
                          : "",
                        fieldKey === "placementConditions" ? "conditional-placement-cell" : "",
                        // A rowSpan cell from a non-final row still touches the table's bottom edge.
                        groupIndex === groups.length - 1 ? "conditional-bottom-cell" : "",
                        fillCellBackground ? cellFillClass(group.value, fieldKey) : "",
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                  >
                    <ConditionalValueView value={group.value} fieldKey={fieldKey} range={range} mapColors={mapColors} />
                  </td>
                )}
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

function renderConditionPath(path: string[], depth: number) {
  // A path shorter than the depth spans the leftover condition columns from its last cell,
  // and an unconditional value (no conditions) spans them all.
  if (path.length === 0) return <th scope="row" colSpan={depth} />;

  return (
    <>
      {path.map((condition, column) => (
        <th key={column} scope="row" colSpan={column === path.length - 1 ? depth - path.length + 1 : undefined}>
          <ConditionLabel condition={condition} />
        </th>
      ))}
    </>
  );
}
