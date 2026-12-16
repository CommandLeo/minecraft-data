import { Portal } from "@ark-ui/react/portal";
import { Tooltip } from "@ark-ui/react/tooltip";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";

import { CellValue } from "#components/CellValue.tsx";
import { FamilyVariantCell } from "#components/FamilyVariantCell.tsx";
import { FilterPopover } from "#components/FilterPopover.tsx";
import { useNameLookup } from "#components/NameMapsContext.tsx";
import { EmojiContext, TagBlocksContext, ValueEmojiContext } from "#components/TagBlocksContext.tsx";
import { useSettings } from "#hooks/useSettings.tsx";
import { useI18n } from "#i18n/index.tsx";
import { cellFillClass } from "#lib/cell-fill.ts";
import {
  conditionalWidthsByField,
  ENTITY_NAME_MAX_CH,
  measureColumnWidthsCached,
  type ConditionalColumnWidths,
} from "#lib/column-widths.ts";
import type { Dataset, FamilyMember, FieldInfo, Row } from "#lib/data-types.ts";
import { layoutFamilyRow } from "#lib/family-layout.ts";
import type { ColumnFilter, FilterState } from "#lib/filters.ts";
import { conditionalFilterSets, orderedFields } from "#lib/filters.ts";
import { localizedName } from "#lib/names.ts";
import { isRangeValue } from "#lib/range.ts";
import { nextTableSort, sortTableRows, type TableSort } from "#lib/row-sort.ts";
import { readTableMetrics } from "#lib/table-metrics.ts";

// Newer Chromium keeps the header inside the scroller and still sticks it to the page, so the
// split-axis layout needs no sync at all. Other browsers fall back to a compositor scroll
// timeline, and browsers without either copy scrollLeft on scroll.
type HeaderMode = "single-axis" | "timeline" | "js";

function resolveHeaderMode(): HeaderMode {
  if (typeof window === "undefined") return "js";
  const supportsSingleAxis =
    typeof window.CSS?.supports === "function" && window.CSS.supports("named-feature(single-axis-scroll-container)");
  if (supportsSingleAxis) return "single-axis";
  return typeof window.ScrollTimeline === "function" ? "timeline" : "js";
}

const headerMode = resolveHeaderMode();
const EMPTY_EMOJI_SETS = { blocks: {}, items: {}, entities: {} };

function fallbackColumnWidths(fields: FieldInfo[]): number[] {
  return fields.map(field =>
    field.key === "name" ? 280 : field.kind === "object" || field.kind === "mixed" ? 320 : 160,
  );
}

// Canvas measurement uses the fallback font until the webfont is ready, so the widths
// remeasure once it is. React has no font-ready primitive; this is an external store.
const fontListeners = new Set<() => void>();
let fontsLoaded = typeof document === "undefined" || document.fonts.status === "loaded";

function markFontsLoaded(): void {
  if (fontsLoaded) return;
  fontsLoaded = true;
  for (const listener of fontListeners) listener();
  fontListeners.clear();
}

function subscribeFonts(listener: () => void): () => void {
  if (fontsLoaded) return () => {};
  fontListeners.add(listener);
  void document.fonts.ready.then(markFontsLoaded);
  return () => {
    fontListeners.delete(listener);
  };
}

function getFontsLoaded(): boolean {
  return fontsLoaded;
}

interface DataTableProps {
  dataset: Dataset;
  rows: Row[];
  grouped: boolean;
  filters: FilterState;
  columnVisibility: Record<string, boolean>;
  columnOrder: string[];
  onColumnOrderChange: (order: string[]) => void;
  onFilterChange: (key: string, filter: ColumnFilter | undefined) => void;
  onClear: () => void;
  memberFilter?: (row: Row, member: FamilyMember) => boolean;
}

export const DataTable = memo(function DataTable({
  dataset,
  rows,
  grouped,
  filters,
  columnVisibility,
  columnOrder,
  onColumnOrderChange,
  onFilterChange,
  onClear,
  memberFilter,
}: DataTableProps) {
  const { locale, t } = useI18n();
  const { names } = useNameLookup();
  const [sorting, setSorting] = useState<TableSort | null>({ id: "name", desc: false });
  const [sortAnnouncement, setSortAnnouncement] = useState("");
  const sortingRef = useRef(sorting);

  const sortedRows = useMemo(
    () => sortTableRows(rows, sorting, dataset.fields),
    // Sorting uses the active locale's collator, so a locale change must invalidate the memo.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [dataset.fields, locale, rows, sorting],
  );

  const { settings } = useSettings();
  const selectedFilters = useMemo(
    () => conditionalFilterSets(filters, settings.showAllConditionalValues) ?? {},
    [filters, settings.showAllConditionalValues],
  );

  // Conditional branches changing height need a fresh virtualizer, or rows keep stale measurements.
  const conditionalKey = useMemo(() => {
    if (settings.showAllConditionalValues) return "all";
    return Object.entries(selectedFilters)
      .map(([key, selected]) => `${key}:${[...selected].toSorted().join(",")}`)
      .toSorted()
      .join("|");
  }, [selectedFilters, settings.showAllConditionalValues]);

  const visibleFields = useMemo(
    () => orderedFields(dataset.fields, columnOrder).filter(field => columnVisibility[field.key] !== false),
    [columnOrder, columnVisibility, dataset.fields],
  );

  const fontsReady = useSyncExternalStore(subscribeFonts, getFontsLoaded);

  // Widths come from the whole dataset by default, so sorting and virtualization cannot resize the columns.
  const { columnWidths, conditionalWidths } = useMemo(() => {
    const empty = {
      columnWidths: fallbackColumnWidths(visibleFields),
      conditionalWidths: {},
    };
    if (typeof document === "undefined") return empty;
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return empty;

    const metrics = readTableMetrics();
    const font = `${metrics.fontSize}px ${metrics.fontFamily}`;
    context.font = font;
    const textWidths = new Map<string, number>();
    const measure = (text: string) => {
      let width = textWidths.get(text);
      if (width === undefined) {
        width = context.measureText(text).width;
        textWidths.set(text, width);
      }
      return width;
    };

    const fitRows = settings.fitColumnsToFilter && rows.length > 0;
    const widthRows = fitRows ? rows : dataset.rows;
    const key = `${font}|${fontsReady}|${locale}|${names ? "names" : "raw"}`;
    const metricsKey = JSON.stringify(metrics);
    const localizeName = names
      ? (id: string, fallback: string) => localizedName(dataset.name, id, names, fallback)
      : undefined;
    return {
      columnWidths: measureColumnWidthsCached(
        visibleFields,
        widthRows,
        measure,
        measure("0"),
        key,
        metrics,
        fitRows ? memberFilter : undefined,
        dataset.name === "entities" ? ENTITY_NAME_MAX_CH : undefined,
        localizeName,
      ),
      // Over the rendered rows, so every subtable reserves only its own condition and value widths.
      conditionalWidths: conditionalWidthsByField(visibleFields, rows, measure, metrics, key, metricsKey),
    };
  }, [
    dataset.name,
    dataset.rows,
    fontsReady,
    locale,
    memberFilter,
    names,
    rows,
    settings.fitColumnsToFilter,
    visibleFields,
  ]);

  const gridTemplate = columnWidths.map(width => `${width}px`).join(" ");

  const rowsModel = useMemo(
    () => sortedRows.map(row => ({ id: String(row.rowKey ?? row.id), original: row })),
    [sortedRows],
  );
  const restGridTemplate = columnWidths
    .slice(1)
    .map(width => `${width}px`)
    .join(" ");
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const headTrackRef = useRef<HTMLDivElement>(null);

  // Translating the track avoids a second scroller's scroll commit, which would trail the body.
  function syncHeaderScroll(): void {
    if (headerMode !== "js") return;
    const body = bodyScrollRef.current;
    const track = headTrackRef.current;
    if (body && track) track.style.translate = `${-body.scrollLeft}px`;
  }

  // Width and mode changes can move the end of the scroll range, so remeasure the header shift.
  useLayoutEffect(() => {
    if (headerMode === "single-axis") return;
    const body = bodyScrollRef.current;
    const track = headTrackRef.current;
    if (!body || !track) return;

    if (headerMode === "js") {
      syncHeaderScroll();
      return;
    }

    const keyframes = (): Keyframe[] => [
      { translate: "0px" },
      { translate: `${-Math.max(0, body.scrollWidth - body.clientWidth)}px` },
    ];
    const animation = track.animate(keyframes(), {
      timeline: new ScrollTimeline({ source: body, axis: "inline" }),
      fill: "both",
    });
    const observer = new ResizeObserver(() => (animation.effect as KeyframeEffect | null)?.setKeyframes(keyframes()));
    observer.observe(body);
    return () => {
      observer.disconnect();
      animation.cancel();
    };
  }, [gridTemplate, settings.stickyNameColumn]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd(event: DragEndEvent): void {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = columnOrder.indexOf(String(active.id));
    const newIndex = columnOrder.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    onColumnOrderChange(arrayMove(columnOrder, oldIndex, newIndex));
  }

  const toggleSort = useCallback(
    (key: string): void => {
      const next = nextTableSort(sortingRef.current, key);
      sortingRef.current = next;
      setSorting(next);
      const field = dataset.fields.find(item => item.key === key);
      if (!next) {
        setSortAnnouncement(t("table.sortCleared"));
        return;
      }
      setSortAnnouncement(
        t("table.sorted", {
          field: field?.label ?? key,
          direction: t(next.desc ? "table.descending" : "table.ascending"),
          count: rows.length,
          entry: t("table.entries", { count: rows.length }),
        }),
      );
    },
    [dataset.fields, rows.length, t],
  );

  function renderHeader(field: FieldInfo) {
    return (
      <SortableHeader
        key={field.key}
        field={field}
        dataset={dataset}
        sort={sorting?.id === field.key ? sorting : null}
        onToggleSort={toggleSort}
        filter={filters[field.key]}
        onFilterChange={onFilterChange}
      />
    );
  }

  const tableHead = (
    <div className="table-head" role="row">
      <SortableContext items={visibleFields.map(field => field.key)} strategy={horizontalListSortingStrategy}>
        {headerMode === "single-axis" ? (
          <div
            ref={headTrackRef}
            className="head-track"
            role="presentation"
            style={{ gridTemplateColumns: gridTemplate } as CSSProperties}
          >
            {visibleFields.map(renderHeader)}
          </div>
        ) : settings.stickyNameColumn ? (
          <>
            <div className="head-pin" role="presentation" style={{ width: `${columnWidths[0] ?? 0}px` }}>
              {visibleFields[0] ? renderHeader(visibleFields[0]) : null}
            </div>
            <div className="head-scroll" role="presentation">
              <div className="head-shift" role="presentation">
                <div
                  ref={headTrackRef}
                  className="head-track"
                  role="presentation"
                  style={{ gridTemplateColumns: restGridTemplate } as CSSProperties}
                >
                  {visibleFields.slice(1).map(renderHeader)}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="head-scroll" role="presentation">
            <div className="head-shift" role="presentation">
              <div
                ref={headTrackRef}
                className="head-track"
                role="presentation"
                style={{ gridTemplateColumns: gridTemplate } as CSSProperties}
              >
                {visibleFields.map(renderHeader)}
              </div>
            </div>
          </div>
        )}
      </SortableContext>
    </div>
  );

  const tableBody = (
    <div className="data-grid" style={{ gridTemplateColumns: gridTemplate } as CSSProperties}>
      {rowsModel.length > 0 ? (
        <VirtualRows
          key={conditionalKey}
          rows={rowsModel}
          fields={visibleFields}
          gridTemplate={gridTemplate}
          conditionalWidths={conditionalWidths}
          mapColors={dataset.mapColors}
          emojis={dataset.emojis}
          selectedFilters={selectedFilters}
          fillCellBackground={settings.fillCellBackground}
          compressFamilyCells={settings.compressFamilyCells}
          stripedRows={settings.stripedRows}
          memberFilter={memberFilter}
        />
      ) : (
        <div
          className="grid-row grid-empty-row"
          role="row"
          style={{ gridTemplateColumns: gridTemplate } as CSSProperties}
        >
          <div className="grid-cell grid-empty-cell" role="cell">
            <div className="empty-state">
              <strong>{t("table.empty.title", { entry: t(`dataset.${dataset.name}.entry`, { count: 0 }) })}</strong>
              <span>{t("table.empty.hint")}</span>
              <button type="button" className="button" onClick={onClear}>
                {t("table.empty.clear")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <EmojiContext.Provider value={dataset.emojis}>
      <ValueEmojiContext.Provider value={dataset.emojiSets ?? EMPTY_EMOJI_SETS}>
        <TagBlocksContext.Provider value={dataset.tagBlocks}>
          <div
            className="table-area"
            role="region"
            aria-label={t("table.scrollRegion", { dataset: t(`dataset.${dataset.name}.title`) })}
          >
            <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
              {sortAnnouncement}
            </div>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <div
                className={`table-grid${settings.stickyNameColumn ? " is-name-sticky" : ""}${headerMode === "single-axis" ? " is-single-axis" : ""}`}
                role="table"
                aria-label={t("table.aria", { dataset: t(`dataset.${dataset.name}.title`) })}
                aria-rowcount={rows.length + 1}
                aria-colcount={visibleFields.length}
              >
                {headerMode === "single-axis" ? (
                  <div className="table-scroll" ref={bodyScrollRef} tabIndex={0}>
                    {tableHead}
                    {tableBody}
                  </div>
                ) : (
                  <>
                    {tableHead}
                    <div className="table-scroll" ref={bodyScrollRef} tabIndex={0} onScroll={syncHeaderScroll}>
                      {tableBody}
                    </div>
                  </>
                )}
              </div>
            </DndContext>
            <div className="table-footer">
              <span>
                {t("table.showing", {
                  shown: rows.length,
                  total: dataset.rows.length,
                  entry: grouped
                    ? t("table.entries", { count: dataset.rows.length })
                    : t(`dataset.${dataset.name}.entry`, { count: dataset.rows.length }),
                })}{" "}
                | {t("table.properties", { count: dataset.fields.length })} ·{" "}
                {t("table.visible", { count: visibleFields.length })}
              </span>
            </div>
          </div>
        </TagBlocksContext.Provider>
      </ValueEmojiContext.Provider>
    </EmojiContext.Provider>
  );
});

interface RowRenderProps {
  conditionalWidths: Record<string, Map<Row, ConditionalColumnWidths>>;
  mapColors: Record<string, string>;
  emojis: Record<string, string>;
  selectedFilters: Record<string, ReadonlySet<string>>;
  fillCellBackground: boolean;
  compressFamilyCells: boolean;
  memberFilter?: (row: Row, member: FamilyMember) => boolean;
}

interface VirtualRowsProps extends RowRenderProps {
  rows: { id: string; original: Row }[];
  fields: FieldInfo[];
  gridTemplate: string;
  stripedRows: boolean;
}

function VirtualRows({
  rows,
  fields,
  gridTemplate,
  conditionalWidths,
  mapColors,
  emojis,
  selectedFilters,
  fillCellBackground,
  compressFamilyCells,
  stripedRows,
  memberFilter,
}: VirtualRowsProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  // The list sits below the page chrome, so the virtualizer needs its offset from the document.
  useLayoutEffect(() => {
    const element = listRef.current;
    if (!element) return;

    const update = () => {
      const next = Math.round(element.getBoundingClientRect().top + window.scrollY);
      setScrollMargin(current => (current === next ? current : next));
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(document.body);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  // Row height plus its top border. Rendered rows are measured, so this only seeds the scrollbar.
  const rowPitch = useMemo(() => {
    const { rowHeight, cellBorder } = readTableMetrics();
    return rowHeight + cellBorder;
  }, []);

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => rowPitch,
    overscan: 6,
    scrollMargin,
    getItemKey: index => rows[index]!.id,
  });

  // Family rows have variable heights, so remeasure the rendered rows when their layout can change.
  // Layout effect: the remeasured positions must land in the same paint as the resize, or the
  // rows visibly shrink and then shift up a frame later.
  useLayoutEffect(() => {
    const element = listRef.current;
    if (!element) return;
    for (const child of element.children) virtualizer.measureElement(child as HTMLElement);
  }, [compressFamilyCells, fields, gridTemplate, selectedFilters, virtualizer]);

  return (
    <div ref={listRef} className="virtual-rows" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map(item => (
        <div
          key={item.key}
          data-index={item.index}
          ref={virtualizer.measureElement}
          className={`virtual-row${stripedRows && item.index % 2 === 1 ? " is-striped-row" : ""}`}
          style={{ transform: `translateY(${item.start - scrollMargin}px)` }}
        >
          <DataRow
            row={rows[item.index]!.original}
            fields={fields}
            gridTemplate={gridTemplate}
            conditionalWidths={conditionalWidths}
            mapColors={mapColors}
            emojis={emojis}
            selectedFilters={selectedFilters}
            fillCellBackground={fillCellBackground}
            compressFamilyCells={compressFamilyCells}
            isFirst={item.index === 0}
            isLast={item.index === rows.length - 1}
            ariaRowIndex={item.index + 2}
            memberFilter={memberFilter}
          />
        </div>
      ))}
    </div>
  );
}

interface SortableHeaderProps {
  field: FieldInfo;
  dataset: Dataset;
  sort: TableSort | null;
  onToggleSort: (key: string) => void;
  filter: ColumnFilter | undefined;
  onFilterChange: (key: string, filter: ColumnFilter | undefined) => void;
}

const SortableHeader = memo(function SortableHeader({
  field,
  dataset,
  sort,
  onToggleSort,
  filter,
  onFilterChange,
}: SortableHeaderProps) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: field.key });
  const sorted = sort ? (sort.desc ? "desc" : "asc") : false;
  const ariaSort = sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined;
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`grid-cell grid-header col-${field.kind}${field.key === "name" ? " col-name" : field.key === "id" ? " col-id" : ""}${isDragging ? " is-dragging" : ""}`}
      role="columnheader"
      aria-sort={ariaSort}
    >
      <div className="th-inner">
        <Tooltip.Root positioning={{ placement: "top", gutter: 4, strategy: "fixed" }}>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              className="drag-handle"
              aria-label={t("table.header.reorder", { field: field.label })}
              {...attributes}
              {...listeners}
            />
          </Tooltip.Trigger>
          <Portal>
            <Tooltip.Positioner className="tooltip-positioner">
              <Tooltip.Content className="tooltip">{t("table.header.drag", { field: field.label })}</Tooltip.Content>
            </Tooltip.Positioner>
          </Portal>
        </Tooltip.Root>
        <button
          type="button"
          className="th-sort"
          aria-description={t("table.header.sortable")}
          onClick={() => onToggleSort(field.key)}
        >
          <span className="th-label">{field.label}</span>
          <SortIcon direction={sorted} />
        </button>
        <FilterPopover
          dataset={dataset}
          field={field}
          filter={filter}
          onChange={nextFilter => onFilterChange(field.key, nextFilter)}
        />
      </div>
    </div>
  );
});

interface DataRowProps extends RowRenderProps {
  row: Row;
  fields: FieldInfo[];
  gridTemplate: string;
  isFirst: boolean;
  isLast: boolean;
  ariaRowIndex: number;
}

const DataRow = memo(function DataRow({
  row,
  fields,
  gridTemplate,
  conditionalWidths,
  mapColors,
  emojis,
  selectedFilters,
  fillCellBackground,
  compressFamilyCells,
  isFirst,
  isLast,
  ariaRowIndex,
  memberFilter,
}: DataRowProps) {
  const layout = useMemo(
    () =>
      row.family
        ? layoutFamilyRow(row, fields, selectedFilters, memberFilter ? member => memberFilter(row, member) : undefined)
        : null,
    [fields, row, selectedFilters, memberFilter],
  );
  const rowStyle = layout
    ? ({
        gridTemplateColumns: gridTemplate,
        "--family-rows": layout.totalRows,
      } as CSSProperties)
    : ({ gridTemplateColumns: gridTemplate } satisfies CSSProperties);
  // A one-row family row is already exactly as tall as its contents; compressing it would
  // only shift labels and values.
  const compressed = compressFamilyCells && layout !== null && layout.totalRows > 1;

  return (
    <div
      className={`grid-row${isFirst ? " is-first" : ""}${isLast ? " is-last" : ""}${row.family ? " is-family-row aligned-family" : ""}${compressed ? " is-compressed" : ""}`}
      style={rowStyle}
      role="row"
      aria-rowindex={ariaRowIndex}
    >
      {fields.map(field => {
        const fieldLayout = layout?.fields.get(field.key);
        // The family id column lists one id per member row, placed on the member's own rows.
        if (layout && field.key === "id" && Array.isArray(row.id)) {
          return (
            <div key={field.key} className="grid-cell cell col-id cell-array" role="cell">
              <div className="array-cells is-vertical">
                {layout.blocks.map(block => (
                  <div
                    key={block.member.id}
                    className="array-cell"
                    style={{ gridRow: `${block.start + 1} / span ${block.span}` }}
                  >
                    <span className="array-cell-text">{block.member.id}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        }
        if (layout && fieldLayout) {
          return (
            <FamilyVariantCell
              key={field.key}
              field={field}
              layout={layout}
              fieldLayout={fieldLayout}
              mapColors={mapColors}
              fillCellBackground={fillCellBackground}
              compress={compressed}
            />
          );
        }

        const value = row[field.key];
        const widths = conditionalWidths[field.key]?.get(row);
        const conditional = value !== null && typeof value === "object" && !Array.isArray(value);
        const array = Array.isArray(value) && value.length > 0 && !isRangeValue(field.range, value);
        const fill = fillCellBackground ? cellFillClass(value, field.key) : "";
        return (
          <div
            key={field.key}
            className={`grid-cell cell col-${field.kind}${field.key === "name" ? " col-name" : field.key === "id" ? " col-id" : ""}${conditional ? " cell-conditional" : ""}${array ? " cell-array" : ""}${fill ? ` ${fill}` : ""}`}
            role="cell"
          >
            <CellValue
              value={value}
              field={field}
              conditionWidths={widths?.conditions}
              valueWidth={widths?.value}
              mapColors={mapColors}
              family={row.family}
              emojis={emojis}
              rowId={typeof row.id === "string" ? row.id : undefined}
              selected={selectedFilters[field.key]}
              fillCellBackground={fillCellBackground}
            />
          </div>
        );
      })}
    </div>
  );
});

function SortIcon({ direction }: { direction: false | "asc" | "desc" }) {
  if (direction === "asc") return <ArrowUp className="sort-icon is-active" />;
  if (direction === "desc") return <ArrowDown className="sort-icon is-active" />;
  return <ChevronsUpDown className="sort-icon" />;
}
