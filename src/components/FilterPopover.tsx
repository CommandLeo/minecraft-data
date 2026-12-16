import { Checkbox } from "@ark-ui/react/checkbox";
import { Popover } from "@ark-ui/react/popover";
import { Portal } from "@ark-ui/react/portal";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, Filter, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { useNameLookup } from "#components/NameMapsContext.tsx";
import { useI18n } from "#i18n/index.tsx";
import type { Dataset, FieldInfo } from "#lib/data-types.ts";
import { getFacet } from "#lib/facets.ts";
import type { ColumnFilter } from "#lib/filters.ts";
import { createFuse } from "#lib/fuzzy.ts";
import { localizeNameFacet } from "#lib/names.ts";

interface FilterPopoverProps {
  dataset: Dataset;
  field: FieldInfo;
  filter: ColumnFilter | undefined;
  onChange: (filter: ColumnFilter | undefined) => void;
}

export function FilterPopover({ dataset, field, filter, onChange }: FilterPopoverProps) {
  const { t } = useI18n();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const searchId = `filter-search-${field.key}`;

  // Once the column scrolls out of view there is nothing left to anchor to.
  useLayoutEffect(() => {
    if (!open) return;
    const closeOnOutside = (): void => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const pane = trigger.closest(".table-scroll")?.getBoundingClientRect();
      const left = pane?.left ?? 0;
      const right = pane?.right ?? window.innerWidth;
      if (rect.right <= left || rect.left >= right) setOpen(false);
    };
    window.addEventListener("scroll", closeOnOutside, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", closeOnOutside, { capture: true });
  }, [open]);

  return (
    <Popover.Root
      lazyMount
      unmountOnExit
      open={open}
      onOpenChange={details => setOpen(details.open)}
      // Portaled to the body: the table header scrolls inside its own pane now, which would clip it.
      positioning={{ placement: "bottom-end", strategy: "fixed", fitViewport: true }}
      // Focus the search field without the native autofocus scroll-into-view jump.
      initialFocusEl={() => document.getElementById(searchId)}
    >
      <Popover.Trigger
        ref={triggerRef}
        className={`filter-trigger${filter ? " is-active" : ""}`}
        aria-label={
          field.unit
            ? t("filter.triggerUnit", { field: field.label, unit: field.unit })
            : t("filter.trigger", { field: field.label })
        }
        aria-pressed={Boolean(filter)}
      >
        <Filter size={13} />
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner className="popover-positioner">
          <Popover.Content className="popover filter-panel">
            <FilterPanel dataset={dataset} field={field} searchId={searchId} filter={filter} onChange={onChange} />
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
}

function FilterPanel({
  dataset,
  field,
  searchId,
  filter,
  onChange,
}: {
  dataset: Dataset;
  field: FieldInfo;
  searchId: string;
  filter: ColumnFilter | undefined;
  onChange: (filter: ColumnFilter | undefined) => void;
}) {
  const [search, setSearch] = useState("");
  const { t, formatNumber } = useI18n();
  const { names } = useNameLookup();
  const baseFacet = useMemo(() => getFacet(dataset, field), [dataset, field]);
  const facet = useMemo(
    () => (field.key === "name" ? localizeNameFacet(dataset, baseFacet, names) : baseFacet),
    [baseFacet, dataset, field.key, names],
  );
  const valueFuse = useMemo(
    () =>
      createFuse(facet.values, [
        "label",
        { name: "value", getFn: item => (typeof item.value === "string" ? item.value : "") },
      ]),
    [facet.values],
  );
  const allKeys = useMemo(() => facet.values.map(value => value.key), [facet]);
  const selected = useMemo(() => new Set(filter ? filter.selected : allKeys), [filter, allKeys]);
  const visible = useMemo(() => {
    const needle = search.trim();
    return needle ? valueFuse.search(needle).map(result => result.item) : facet.values;
  }, [facet.values, search, valueFuse]);

  // Name and ID lists hold thousands of values, so only the rows in view are mounted.
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 27,
    overscan: 8,
    getItemKey: index => visible[index]!.key,
  });

  function toggle(key: string): void {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    if (next.size === allKeys.length) onChange(undefined);
    else onChange({ type: "values", selected: [...next] });
  }

  return (
    <>
      <div className="popover-heading">
        <div>
          <Popover.Title className="popover-title">
            {field.unit
              ? t("filter.titleUnit", { field: field.label, unit: field.unit })
              : t("filter.title", { field: field.label })}
          </Popover.Title>
          <Popover.Description className="popover-description">
            {filter
              ? t("filter.selectedOf", {
                  selected: formatNumber(selected.size),
                  total: formatNumber(allKeys.length),
                })
              : t("filter.allSelected")}
          </Popover.Description>
        </div>
        <Popover.CloseTrigger className="icon-btn" aria-label={t("filter.close")}>
          <X size={15} />
        </Popover.CloseTrigger>
      </div>

      <input
        id={searchId}
        className="input filter-search"
        type="search"
        value={search}
        onChange={event => {
          setSearch(event.target.value);
          scrollRef.current?.scrollTo({ top: 0 });
        }}
        placeholder={t("filter.searchPlaceholder", { field: field.label })}
        aria-label={t("filter.searchLabel", { field: field.label })}
      />

      <div className="filter-actions">
        <button type="button" className="text-button" onClick={() => onChange(undefined)}>
          {t("filter.selectAll")}
        </button>
        <button type="button" className="text-button" onClick={() => onChange({ type: "values", selected: [] })}>
          {t("filter.deselectAll")}
        </button>
      </div>

      <div className="filter-values" ref={scrollRef}>
        {visible.length > 0 ? (
          <div className="filter-values-track" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map(item => {
              const value = visible[item.index]!;
              return (
                <div
                  key={item.key}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className="filter-value-row"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  <Checkbox.Root
                    className="checkbox-row"
                    checked={selected.has(value.key)}
                    onCheckedChange={() => toggle(value.key)}
                  >
                    <Checkbox.Control className="checkbox-control">
                      <Checkbox.Indicator>
                        <Check size={11} strokeWidth={3} />
                      </Checkbox.Indicator>
                    </Checkbox.Control>
                    <Checkbox.Label className="checkbox-label">
                      <span className="checkbox-text">{value.label}</span>
                      <span className="checkbox-count">{formatNumber(value.count)}</span>
                    </Checkbox.Label>
                    <Checkbox.HiddenInput />
                  </Checkbox.Root>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="filter-empty">{t("filter.empty")}</div>
        )}
      </div>

      <div className="popover-footer">
        <button type="button" className="text-button" onClick={() => onChange(undefined)} disabled={!filter}>
          {t("filter.clearOne")}
        </button>
      </div>
    </>
  );
}
