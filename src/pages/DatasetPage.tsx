import { useDownload } from "@ark-ui/react/download-trigger";
import { X } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useTransition } from "react";

import { ColumnPicker } from "#components/ColumnPicker.tsx";
import { DatasetMenu } from "#components/DatasetMenu.tsx";
import { DataTable } from "#components/DataTable.tsx";
import { NameMapsProvider } from "#components/NameMapsContext.tsx";
import { QueryPreview } from "#components/QueryPreview.tsx";
import { SearchBar, type SearchBarHandle } from "#components/SearchBar.tsx";
import type { DatasetName } from "#data/fields.ts";
import { useNameMaps } from "#hooks/useNameMaps.ts";
import { useSettings } from "#hooks/useSettings.tsx";
import { localizeDataset } from "#i18n/fields.ts";
import { useI18n } from "#i18n/index.tsx";
import { filterSelectedValues } from "#lib/conditional.ts";
import type { Dataset, Row } from "#lib/data-types.ts";
import { memberFilterFor, resolveRows } from "#lib/dataset-rows.ts";
import { exportRows } from "#lib/export.ts";
import { groupDataset } from "#lib/families.ts";
import {
  AUTO_COLUMNS,
  appendShownFields,
  buildFieldMap,
  compileFilters,
  conditionalFilterSets,
  decodeColumns,
  decodeFilters,
  encodeColumns,
  encodeFilters,
  isEmptyFilter,
  MAX_FILTERS_LENGTH,
  orderedFields,
  queryFieldKeys,
  filterSummary,
  type ColumnFilter,
  type FilterState,
} from "#lib/filters.ts";
import { stateMatchedRow } from "#lib/query/conditional-state.ts";
import type { QueryContext } from "#lib/query/evaluate.ts";
import { buildFieldLookup, parseQuery } from "#lib/query/parse.ts";
import { SuggestionEngine } from "#lib/query/suggest.ts";
import { supportFieldKeys, type BlockLookup } from "#lib/query/support.ts";
import type { QueryField, QueryNode, QueryValue } from "#lib/query/types.ts";
import { fieldValueExists } from "#lib/query/values.ts";
import { addRecent, getRecent, removeRecent } from "#lib/recent.ts";

interface DatasetPageProps {
  name: DatasetName;
  dataset: Dataset;
  query: string;
  columns: string | undefined;
  filters: string | undefined;
  onQueryChange: (query: string) => void;
  onColumnsChange: (columns: string | undefined) => void;
  onFiltersChange: (filters: string | undefined) => void;
}

export function DatasetPage({
  name,
  dataset,
  query,
  columns,
  filters,
  onQueryChange,
  onColumnsChange,
  onFiltersChange,
}: DatasetPageProps) {
  return (
    <DatasetView
      dataset={dataset}
      name={name}
      query={query}
      columns={columns}
      filters={filters}
      onQueryChange={onQueryChange}
      onColumnsChange={onColumnsChange}
      onFiltersChange={onFiltersChange}
    />
  );
}

function DatasetView({
  dataset: sourceDataset,
  name,
  query: queryFromUrl,
  columns: columnsFromUrl,
  filters: filtersFromUrl,
  onQueryChange,
  onColumnsChange,
  onFiltersChange,
}: {
  dataset: Dataset;
  name: DatasetName;
  query: string;
  columns: string | undefined;
  filters: string | undefined;
  onQueryChange: (query: string) => void;
  onColumnsChange: (columns: string | undefined) => void;
  onFiltersChange: (filters: string | undefined) => void;
}) {
  const { locale, t } = useI18n();
  const names = useNameMaps(sourceDataset.version);
  const dataset = useMemo(() => localizeDataset(sourceDataset, locale), [sourceDataset, locale]);
  const { settings } = useSettings();
  const [query, setQuery] = useState(queryFromUrl);
  const [searchFocused, setSearchFocused] = useState(false);
  const [filters, setFilters] = useState<FilterState>(() => decodeFilters(dataset.fields, filtersFromUrl));
  const [selection, setSelection] = useState(() =>
    decodeColumns(dataset.fields, columnsFromUrl === AUTO_COLUMNS ? undefined : columnsFromUrl),
  );
  const [autoColumns, setAutoColumns] = useState(columnsFromUrl === AUTO_COLUMNS);
  const [recent, setRecent] = useState(() => getRecent(name));
  const searchRef = useRef<SearchBarHandle>(null);
  // Column flips re-render every visible cell; keep the old table interactive while it happens.
  const [, startColumnsTransition] = useTransition();

  const grouped = (name === "blocks" || name === "entities") && settings.groupFamilies;
  const viewDataset = useMemo(() => (grouped ? groupDataset(dataset) : dataset), [dataset, grouped]);

  const engine = useMemo(() => new SuggestionEngine(viewDataset, names), [viewDataset, names]);
  const nameLookup = useMemo(() => ({ dataset: name, names }), [name, names]);
  const fieldByKey = useMemo(() => buildFieldMap(dataset.fields), [dataset.fields]);
  const fieldLookup = useMemo(() => buildFieldLookup(dataset.fields), [dataset.fields]);
  const valueExists = useCallback(
    (field: QueryField, value: QueryValue): boolean => {
      const info = fieldByKey.get(field.key);
      if (!info) return true;
      return (
        fieldValueExists(viewDataset, info, value) ||
        (viewDataset !== dataset && fieldValueExists(dataset, info, value))
      );
    },
    [dataset, fieldByKey, viewDataset],
  );
  const rangeFields = useMemo(
    () => new Set(dataset.fields.filter(field => field.range === true).map(field => field.key)),
    [dataset.fields],
  );
  const blockLookup = useMemo<BlockLookup | undefined>(() => {
    if (name !== "blocks") return undefined;
    const byId = new Map<string, Row>();
    for (const row of dataset.rows) {
      if (typeof row.id === "string") byId.set(row.id.toLowerCase(), row);
    }
    return id => byId.get(id);
  }, [dataset.rows, name]);
  const flatById = useMemo(() => {
    const rows = new Map<string, Row>();
    for (const row of dataset.rows) {
      if (typeof row.id === "string") rows.set(row.id, row);
    }
    return rows;
  }, [dataset.rows]);
  const queryContext = useMemo<QueryContext>(
    () => ({ lookupBlock: blockLookup, rangeFields }),
    [blockLookup, rangeFields],
  );
  const selectedFilters = useMemo(
    () => conditionalFilterSets(filters, settings.showAllConditionalValues),
    [filters, settings.showAllConditionalValues],
  );
  const fieldKeys = useMemo(() => dataset.fields.map(field => field.key), [dataset.fields]);
  // One filtered copy per row and filter set, so the conditional state cache survives a new query.
  const filteredBase = useMemo(() => {
    const cache = new WeakMap<Row, Row>();
    return (row: Row): Row => {
      if (!selectedFilters) return row;
      let filtered = cache.get(row);
      if (!filtered) {
        filtered = filterSelectedValues(row, selectedFilters, rangeFields);
        cache.set(row, filtered);
      }
      return filtered;
    };
  }, [rangeFields, selectedFilters]);
  const deferredQuery = useDeferredValue(query);
  const parsed = useMemo(
    () =>
      parseQuery(deferredQuery, fieldLookup, {
        hasBlock: blockLookup ? id => Boolean(blockLookup(id)) : undefined,
        valueExists,
      }),
    [deferredQuery, fieldLookup, blockLookup, valueExists],
  );
  // Errors are shown once the user leaves the field, so typing is not interrupted by messages.
  const visibleError = searchFocused ? null : parsed.error;
  const [lastValid, setLastValid] = useState<{ query: string; ast: QueryNode | null }>({ query: "", ast: null });

  // Adjust state during render when the router query changes externally (back/forward, nav links).
  const [urlQuery, setUrlQuery] = useState(queryFromUrl);
  if (queryFromUrl !== urlQuery) {
    setUrlQuery(queryFromUrl);
    setQuery(queryFromUrl);
  }

  // The column selection lives in the URL too, so another tab or history navigation can change it.
  const [urlColumns, setUrlColumns] = useState(columnsFromUrl);
  if (columnsFromUrl !== urlColumns) {
    setUrlColumns(columnsFromUrl);
    setAutoColumns(columnsFromUrl === AUTO_COLUMNS);
    // Plain setStates: startTransition is illegal during render, and this only runs on
    // history navigation (the picker path wraps its own update in a transition).
    setSelection(decodeColumns(dataset.fields, columnsFromUrl === AUTO_COLUMNS ? undefined : columnsFromUrl));
  }

  // Filters are part of the shared view; back/forward and edited URLs must replace them.
  const [urlFilters, setUrlFilters] = useState(filtersFromUrl);
  if (filtersFromUrl !== urlFilters) {
    setUrlFilters(filtersFromUrl);
    setFilters(decodeFilters(dataset.fields, filtersFromUrl));
  }

  // Adjust state during render so the preview keeps the last valid AST while the user types an invalid one.
  // Compare the settled query: a whitespace-only query stores "", so the raw query would re-set it forever.
  const settledQuery = deferredQuery.trim() ? deferredQuery : "";
  if (settledQuery !== lastValid.query) {
    if (!settledQuery) setLastValid({ query: "", ast: null });
    else if (!parsed.error && parsed.ast) setLastValid({ query: settledQuery, ast: parsed.ast });
  }

  const activeAst = parsed.error ? lastValid.ast : parsed.ast;

  // Auto columns follow the query: name plus every field the last valid query mentions, and the
  // properties that decide a support term when they can be read from the referenced block.
  const autoSelection = useMemo(
    () =>
      decodeColumns(
        dataset.fields,
        [
          "name",
          ...queryFieldKeys(activeAst),
          ...supportFieldKeys(activeAst, blockLookup, key => fieldByKey.has(key)),
        ].join(" "),
      ),
    [activeAst, blockLookup, dataset.fields, fieldByKey],
  );
  const activeSelection = autoColumns ? autoSelection : selection;

  useEffect(() => {
    const timer = window.setTimeout(() => onQueryChange(query), 180);
    return () => window.clearTimeout(timer);
  }, [query, onQueryChange]);

  const changeVisibility = useCallback(
    (next: Record<string, boolean>): void => {
      setAutoColumns(false);
      const order = appendShownFields(dataset.fields, activeSelection.order, activeSelection.visibility, next);
      startColumnsTransition(() => {
        setSelection({ visibility: next, order });
      });
      onColumnsChange(encodeColumns(dataset.fields, next, order));
    },
    [activeSelection.order, activeSelection.visibility, dataset.fields, onColumnsChange, startColumnsTransition],
  );

  const changeColumnOrder = useCallback(
    (next: string[]): void => {
      setAutoColumns(false);
      setSelection({ visibility: activeSelection.visibility, order: next });
      onColumnsChange(encodeColumns(dataset.fields, activeSelection.visibility, next));
    },
    [activeSelection.visibility, dataset.fields, onColumnsChange],
  );

  const visibleFields = useMemo(
    () =>
      orderedFields(dataset.fields, activeSelection.order).filter(
        field => activeSelection.visibility[field.key] !== false,
      ),
    [activeSelection.order, activeSelection.visibility, dataset.fields],
  );

  function shareUrl(): string {
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("v", dataset.version);
    if (query.trim()) url.searchParams.set("q", query);
    const columns = autoColumns
      ? AUTO_COLUMNS
      : encodeColumns(dataset.fields, activeSelection.visibility, activeSelection.order);
    if (columns) url.searchParams.set("prop", columns);
    const encodedFilters = encodeFilters(filters);
    if (encodedFilters && encodedFilters.length <= MAX_FILTERS_LENGTH) url.searchParams.set("filter", encodedFilters);
    return url.toString();
  }

  const { download } = useDownload({
    fileName: `${dataset.version}-${name}.json`,
    mimeType: "application/json",
    data: () => JSON.stringify(exportEntries()),
  });

  const compiledFilters = useMemo(() => compileFilters(filters, fieldByKey), [fieldByKey, filters]);
  const { filteredRows, displayRows } = useMemo(
    () =>
      resolveRows({
        rows: viewDataset.rows,
        ast: activeAst,
        filters: compiledFilters,
        fieldKeys,
        context: queryContext,
        filter: filteredBase,
        byId: flatById,
        pruneStates: !settings.showAllConditionalValues,
      }),
    [
      activeAst,
      compiledFilters,
      fieldKeys,
      filteredBase,
      flatById,
      queryContext,
      settings.showAllConditionalValues,
      viewDataset.rows,
    ],
  );

  const memberFilter = useMemo(
    () =>
      memberFilterFor({
        grouped,
        filterMembers: !settings.showAllConditionalValues,
        ast: activeAst,
        filters: compiledFilters,
        context: queryContext,
        filter: filteredBase,
      }),
    [activeAst, compiledFilters, filteredBase, grouped, queryContext, settings.showAllConditionalValues],
  );

  // Recorded once the query rests. The match count is deliberately not a dependency: it only
  // guards the moment the timer arms, and tracking it restarted the timer on filters and settings.
  // oxlint-disable react-hooks/exhaustive-deps -- match count intentionally guards only when the timer arms
  useEffect(() => {
    if (!deferredQuery.trim() || parsed.error || !parsed.ast || filteredRows.length === 0) return;
    const timer = window.setTimeout(() => {
      addRecent(name, deferredQuery);
      setRecent(getRecent(name));
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [deferredQuery, parsed.error, parsed.ast, name]);
  // oxlint-enable react-hooks/exhaustive-deps

  const errorSuggestion =
    visibleError?.field && !fieldByKey.has(visibleError.field) ? engine.fieldSuggestion(visibleError.field) : null;
  const activeFilters = Object.entries(filters).filter(([, filter]) => !isEmptyFilter(filter));

  const changeFilter = useCallback(
    (key: string, filter: ColumnFilter | undefined): void => {
      const next = { ...filters };
      if (filter) next[key] = filter;
      else delete next[key];
      setFilters(next);
      const encoded = encodeFilters(next);
      // Very large selections stay local rather than producing a URL a static host will reject.
      if (encoded === undefined || encoded.length <= MAX_FILTERS_LENGTH) onFiltersChange(encoded);
    },
    [filters, onFiltersChange],
  );

  const clearFilters = useCallback((): void => {
    setFilters({});
    onFiltersChange(undefined);
  }, [onFiltersChange]);

  const clearAll = useCallback((): void => {
    setQuery("");
    clearFilters();
  }, [clearFilters]);

  const removeRecentQuery = useCallback(
    (value: string): void => {
      removeRecent(name, value);
      setRecent(getRecent(name));
    },
    [name],
  );

  function resetColumns(): void {
    setAutoColumns(false);
    setSelection(decodeColumns(dataset.fields, undefined));
    onColumnsChange(undefined);
  }

  function showAllColumns(): void {
    setAutoColumns(false);
    const order = dataset.fields.map(field => field.key);
    const visibility = Object.fromEntries(order.map(key => [key, true]));
    startColumnsTransition(() => setSelection({ visibility, order }));
    onColumnsChange(encodeColumns(dataset.fields, visibility, order));
  }

  function enterAutoColumns(): void {
    setAutoColumns(true);
    onColumnsChange(AUTO_COLUMNS);
  }

  function exportEntries(): Record<string, unknown>[] {
    return exportRows(displayRows, visibleFields, {
      filter: filteredBase,
      byId: flatById,
      memberFilter,
      prune:
        activeAst && !settings.showAllConditionalValues
          ? row => stateMatchedRow(row, fieldKeys, activeAst, queryContext)
          : undefined,
    });
  }

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">{t("page.heading", { dataset: t(`dataset.${name}.title`) })}</h1>
          <div className="page-facts">
            <span>
              {t("page.fact.rows", {
                count: dataset.rows.length,
                entry: t(`dataset.${name}.entry`, { count: dataset.rows.length }),
              })}
            </span>
            <span>{t("page.fact.properties", { count: dataset.fields.length })}</span>
            <span>{dataset.version}</span>
          </div>
        </div>
      </header>

      <div className="toolbar">
        <div className="search-column">
          <SearchBar
            ref={searchRef}
            dataset={viewDataset}
            referenceDataset={sourceDataset}
            engine={engine}
            query={query}
            error={visibleError}
            recent={recent}
            onQueryChange={setQuery}
            onRemoveRecent={removeRecentQuery}
            onFocusChange={setSearchFocused}
          />
        </div>
        <div className="toolbar-actions">
          <ColumnPicker
            fields={dataset.fields}
            visibility={activeSelection.visibility}
            auto={autoColumns}
            onChange={changeVisibility}
            onShowAll={showAllColumns}
            onAuto={enterAutoColumns}
            onReset={resetColumns}
          />
          <DatasetMenu onExport={download} shareUrl={shareUrl()} />
        </div>
      </div>

      <QueryPreview
        ast={parsed.error ? lastValid.ast : parsed.ast}
        error={visibleError}
        errorSuggestion={errorSuggestion}
        fields={dataset.fields}
        isStale={Boolean(visibleError && lastValid.ast)}
        onSelectSpan={(start, end) => searchRef.current?.selectSpan(start, end)}
        trailing={
          activeFilters.length > 0 && (
            <div className="filter-chips">
              <div className="filter-chips-track">
                {activeFilters.map(([key, filter]) => {
                  const field = fieldByKey.get(key);
                  return (
                    <span className="filter-chip" key={key}>
                      <span className="filter-chip-name">{field?.label ?? key}</span>
                      <span className="filter-chip-value">{filterSummary(filter)}</span>
                      <button
                        type="button"
                        className="filter-chip-remove"
                        aria-label={t("filter.remove", { field: field?.label ?? key })}
                        onClick={() => changeFilter(key, undefined)}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  );
                })}
              </div>
              <button type="button" className="text-button filter-clear" onClick={clearFilters}>
                {t("filter.clear")}
              </button>
            </div>
          )
        }
      />

      <NameMapsProvider value={nameLookup}>
        <DataTable
          dataset={viewDataset}
          grouped={grouped}
          rows={displayRows}
          filters={filters}
          columnVisibility={activeSelection.visibility}
          columnOrder={activeSelection.order}
          onColumnOrderChange={changeColumnOrder}
          onFilterChange={changeFilter}
          onClear={clearAll}
          memberFilter={memberFilter}
        />
      </NameMapsProvider>
    </section>
  );
}
