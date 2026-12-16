import { Fragment } from "react";

import { ConditionLabel, ConditionalValueView, type MapColors } from "#components/CellParts.tsx";
import { useNameLookup } from "#components/NameMapsContext.tsx";
import { cellFillClass } from "#lib/cell-fill.ts";
import type { FieldInfo } from "#lib/data-types.ts";
import type { FamilyBlock, FamilyFieldLayout, FamilyRowLayout, VariantGroup } from "#lib/family-layout.ts";
import { groupRowSpans, pathRowSpans } from "#lib/family-layout.ts";
import { localizedName } from "#lib/names.ts";

interface FamilyVariantCellProps {
  field: FieldInfo;
  layout: FamilyRowLayout;
  fieldLayout: FamilyFieldLayout;
  mapColors: MapColors;
  fillCellBackground: boolean;
}

export function FamilyVariantCell({
  field,
  layout,
  fieldLayout,
  mapColors,
  fillCellBackground,
  compress,
}: FamilyVariantCellProps & { compress: boolean }) {
  const { dataset, names } = useNameLookup();
  if (fieldLayout.stateDepth === 0) {
    return (
      <SharedValueCell
        field={field}
        layout={layout}
        fieldLayout={fieldLayout}
        mapColors={mapColors}
        fillCellBackground={fillCellBackground}
      />
    );
  }

  const columns = `max-content repeat(${fieldLayout.stateDepth}, max-content) minmax(0, 1fr)`;
  const valueColumn = 2 + fieldLayout.stateDepth;

  function renderBlocks() {
    const cells = [];
    for (let index = 0; index < layout.blocks.length;) {
      const first = layout.blocks[index]!;
      const groups = fieldLayout.groups.get(first.member.name) ?? [];
      const signature = fieldLayout.signatures?.get(first.member.name) ?? JSON.stringify(groups);
      let end = index + 1;
      while (end < layout.blocks.length) {
        const next = layout.blocks[end]!;
        const nextSignature =
          fieldLayout.signatures?.get(next.member.name) ??
          JSON.stringify(fieldLayout.groups.get(next.member.name) ?? []);
        if (nextSignature !== signature) break;
        end += 1;
      }

      const run = layout.blocks.slice(index, end);
      const last = run[run.length - 1]!;
      const runStart = first.start;
      const runSpan = last.start + last.span - runStart;
      const familyEnd = last.start + last.span === layout.totalRows;
      const spans = groupRowSpans(groups, runSpan, compress);
      let row = runStart;

      cells.push(
        <Fragment key={first.member.id}>
          {run.map((block, nameIndex) => (
            <div
              key={block.member.id}
              className={`variant-name${nameIndex < run.length - 1 ? " is-continued" : ""}${familyEnd && nameIndex === run.length - 1 ? " is-family-end" : ""}`}
              style={{ gridColumn: 1, gridRow: `${block.start + 1} / span ${block.span}` }}
            >
              {localizedName(dataset, block.member.id, names, block.member.name)}
            </div>
          ))}
          {groups.map((group, groupIndex) => {
            const span = spans[groupIndex] ?? 1;
            const groupRow = row;
            row += span;
            return (
              <VariantGroupCells
                key={`${first.member.id}-${groupIndex}`}
                group={group}
                start={groupRow}
                span={span}
                stateDepth={fieldLayout.stateDepth}
                valueColumn={valueColumn}
                fieldKey={field.key}
                range={field.range}
                mapColors={mapColors}
                fillCellBackground={fillCellBackground}
                compress={compress}
                blockEnd={groupIndex === groups.length - 1}
                familyEnd={familyEnd && groupIndex === groups.length - 1}
              />
            );
          })}
        </Fragment>,
      );
      index = end;
    }
    return cells;
  }

  return (
    <div
      className={`grid-cell cell col-${field.kind} cell-conditional variant-cell`}
      role="cell"
      style={{ gridTemplateColumns: columns }}
    >
      {renderBlocks()}
    </div>
  );
}

// Scalar/array properties list only the variants that share each value.
function SharedValueCell({ field, layout, fieldLayout, mapColors, fillCellBackground }: FamilyVariantCellProps) {
  const { dataset, names } = useNameLookup();
  const runs: { start: number; end: number; blocks: FamilyBlock[]; value: unknown }[] = [];

  for (const block of layout.blocks) {
    const value = fieldLayout.groups.get(block.member.name)?.[0]?.value;
    const last = runs[runs.length - 1];
    if (last && JSON.stringify(last.value) === JSON.stringify(value)) {
      last.blocks.push(block);
      last.end = block.start + block.span;
    } else {
      runs.push({ start: block.start, end: block.start + block.span, blocks: [block], value });
    }
  }

  // A filtered family must keep variant names so a single shared value is not read as family-wide.
  const compact = runs.length === 1 && !layout.filtered;

  return (
    <div
      className={`grid-cell cell col-${field.kind} cell-conditional variant-cell`}
      role="cell"
      style={{ gridTemplateColumns: compact ? "minmax(0, 1fr)" : "minmax(0, 1fr) max-content" }}
    >
      {runs.map(run => (
        <Fragment key={run.start}>
          {!compact &&
            run.blocks.map((block, blockIndex) => (
              <div
                key={block.member.id}
                className={`variant-name${blockIndex < run.blocks.length - 1 ? " is-continued" : ""}${run.end === layout.totalRows && blockIndex === run.blocks.length - 1 ? " is-family-end" : ""}`}
                style={{ gridColumn: 1, gridRow: `${block.start + 1} / span ${block.span}` }}
              >
                {localizedName(dataset, block.member.id, names, block.member.name)}
              </div>
            ))}
          <div
            className={`variant-value is-single-value is-block-end${run.end === layout.totalRows ? " is-family-end" : ""}${fillCellBackground ? ` ${cellFillClass(run.value, field.key)}` : ""}`}
            style={{
              gridColumn: compact ? 1 : 2,
              gridRow: `${run.start + 1} / span ${run.end - run.start}`,
            }}
          >
            <ConditionalValueView value={run.value} fieldKey={field.key} range={field.range} mapColors={mapColors} />
          </div>
        </Fragment>
      ))}
    </div>
  );
}

function VariantGroupCells({
  group,
  start,
  span,
  stateDepth,
  valueColumn,
  fieldKey,
  range,
  mapColors,
  fillCellBackground,
  compress,
  blockEnd,
  familyEnd,
}: {
  group: VariantGroup;
  start: number;
  span: number;
  stateDepth: number;
  valueColumn: number;
  fieldKey: string;
  range?: boolean;
  mapColors: MapColors;
  fillCellBackground: boolean;
  compress: boolean;
  blockEnd: boolean;
  familyEnd: boolean;
}) {
  const endClass = `${blockEnd ? " is-block-end" : ""}${familyEnd ? " is-family-end" : ""}`;
  const pathCount = Math.max(1, group.paths.length);
  const rows: { start: number; span: number }[] = [];
  let rowStart = start;
  for (const rowSpan of pathRowSpans(span, pathCount, compress)) {
    rows.push({ start: rowStart, span: rowSpan });
    rowStart += rowSpan;
  }

  return (
    <>
      {rows.map((row, rowIndex) => {
        const path = group.paths[rowIndex];
        const rowEndClass = rowIndex === rows.length - 1 ? endClass : "";
        return (
          <Fragment key={rowIndex}>
            {Array.from({ length: stateDepth }, (_, column) => {
              const condition = path?.[column];
              return (
                <div
                  key={column}
                  className={`variant-state${condition ? "" : " is-empty"}${rowEndClass}`}
                  style={{ gridColumn: column + 2, gridRow: `${row.start + 1} / span ${row.span}` }}
                >
                  {condition && <ConditionLabel condition={condition} />}
                </div>
              );
            })}
          </Fragment>
        );
      })}
      <div
        className={`variant-value${endClass}${fillCellBackground ? ` ${cellFillClass(group.value, fieldKey)}` : ""}`}
        style={{ gridColumn: valueColumn, gridRow: `${start + 1} / span ${span}` }}
      >
        <ConditionalValueView value={group.value} fieldKey={fieldKey} range={range} mapColors={mapColors} />
      </div>
    </>
  );
}
