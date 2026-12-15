import { Combobox, createListCollection, useCombobox } from "@ark-ui/react/combobox";
import { useHotkeys } from "@ark-ui/react/hotkeys";
import { Portal } from "@ark-ui/react/portal";
import { Tooltip } from "@ark-ui/react/tooltip";
import { useVirtualizer } from "@tanstack/react-virtual";
import { X } from "lucide-react";
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { QueryHighlight } from "#components/QueryHighlight.tsx";
import { SearchHelp } from "#components/SearchHelp.tsx";
import type { MessageKey } from "#i18n/core.ts";
import { useI18n } from "#i18n/index.tsx";
import type { Dataset } from "#lib/data-types.ts";
import { buildFieldLookup } from "#lib/query/parse.ts";
import {
  appendSnippetAt,
  insertSuggestionAt,
  suggestionSpan,
  type Suggestion,
  type SuggestionEngine,
} from "#lib/query/suggest.ts";
import { MAX_QUERY_LENGTH } from "#lib/query/syntax.ts";
import { tokenize } from "#lib/query/tokenize.ts";
import type { QueryError } from "#lib/query/types.ts";

const EXAMPLES: Record<Dataset["name"], string[]> = {
  blocks: [
    "destroyTime > 1 AND NOT liquid",
    "soundType IN [wood, stone]",
    'blockTags ~ "mineable"',
    "requiredToolTier = null",
    "(lightEmission > 0 OR liquid) AND fullCube",
    "supportsAbove torch",
  ],
  items: [
    "rarity IN [rare, epic]",
    "food AND foodNutrition >= 8",
    "durability > 100 AND NOT food",
    'itemTags ~ "pickaxe"',
    "durability = null",
    'creativeTabs = "Building Blocks"',
  ],
  entities: [
    "mobCategory = monster",
    "maxHealth >= 100 OR baseArmor > 10",
    "mobCategory IN [monster, creature]",
    "width > 2 AND height >= 2",
    "opensDoors",
    "undead AND NOT fireImmune",
  ],
};

/** Above this many suggestions the list renders only visible rows; the panel scrolls either way. */
const VIRTUALIZE_AFTER = 40;

type SuggestionRow =
  | { kind: "group"; key: string; group: string; total: number }
  | { kind: "item"; key: string; item: Suggestion; index: number };

export interface SearchBarHandle {
  selectSpan(start: number, end: number): void;
  focus(): void;
}

interface SearchBarProps {
  dataset: Dataset;
  /** Unlocalized and ungrouped, so the copied reference is always English. */
  referenceDataset: Dataset;
  engine: SuggestionEngine;
  query: string;
  error: QueryError | null;
  recent: string[];
  onQueryChange: (query: string) => void;
  onRemoveRecent: (query: string) => void;
  onFocusChange: (focused: boolean) => void;
}

export const SearchBar = forwardRef<SearchBarHandle, SearchBarProps>(function SearchBar(
  { dataset, referenceDataset, engine, query, error, recent, onQueryChange, onRemoveRecent, onFocusChange },
  ref,
) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const pendingCursor = useRef<number | null>(null);
  const originalSetSelectionRange = useRef<HTMLInputElement["setSelectionRange"] | null>(null);
  const forceSelection = useRef(false);
  const [cursor, setCursor] = useState(query.length);
  const [open, setOpen] = useState(false);

  const suggestions = useMemo(() => engine.suggest({ query, cursor, recent }), [engine, query, cursor, recent]);

  const collection = useMemo(
    () =>
      createListCollection<Suggestion>({
        items: suggestions,
        itemToString: item => item.label,
        itemToValue: item => item.id,
        groupBy: item => item.group,
      }),
    [suggestions],
  );

  const tokens = useMemo(() => tokenize(query), [query]);
  const fields = useMemo(() => buildFieldLookup(dataset.fields), [dataset.fields]);
  const currentToken = tokens.find(token => cursor >= token.start && cursor <= token.end);
  const needle = currentToken?.type === "string" ? currentToken.value : (currentToken?.value ?? "");

  // Long value and block lists are flattened with their group labels so only the rows in view mount.
  const longList = suggestions.length > VIRTUALIZE_AFTER;
  const scrollRef = useRef<HTMLDivElement>(null);
  const { rows, longGroup } = useMemo<{ rows: SuggestionRow[]; longGroup: string | null }>(() => {
    if (!longList) return { rows: [], longGroup: null };
    const flatIndex = new Map(collection.items.map((item, index) => [item.id, index]));
    const result: SuggestionRow[] = [];
    let groupCount = 0;
    let singleLabel: string | null = null;
    for (const [group, items] of collection.group()) {
      groupCount += 1;
      const total = items[0]?.groupTotal ?? items.length;
      singleLabel = `${group} (${total})`;
      result.push({ kind: "group", key: `group:${group}`, group, total });
      for (const item of items) {
        result.push({ kind: "item", key: `item:${item.id}`, item, index: flatIndex.get(item.id) ?? 0 });
      }
    }
    return { rows: result, longGroup: groupCount === 1 ? singleLabel : null };
  }, [collection, longList]);
  const rowIndexByItem = useMemo(() => {
    const mapping: number[] = [];
    rows.forEach((row, rowIndex) => {
      if (row.kind === "item") mapping[row.index] = rowIndex;
    });
    return mapping;
  }, [rows]);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: index => (rows[index]?.kind === "group" ? 26 : 32),
    overscan: 8,
    getItemKey: index => rows[index]?.key ?? index,
  });

  const combobox = useCombobox({
    collection,
    inputValue: query,
    open,
    openOnChange: true,
    closeOnSelect: false,
    allowCustomValue: true,
    inputBehavior: "autohighlight",
    selectionBehavior: "preserve",
    positioning: { strategy: "absolute" },
    scrollToIndexFn: details => {
      if (!longList) {
        const element = details.getElement();
        const scroller = scrollRef.current;
        if (!element || !scroller) return;
        const row = element.getBoundingClientRect();
        const view = scroller.getBoundingClientRect();
        if (row.top < view.top) scroller.scrollTop -= view.top - row.top;
        else if (row.bottom > view.bottom) scroller.scrollTop += row.bottom - view.bottom;
        return;
      }
      const rowIndex = rowIndexByItem[details.index];
      if (rowIndex === undefined) return;
      flushSync(() => virtualizer.scrollToIndex(rowIndex, { align: "center", behavior: "auto" }));
    },
    onOpenChange: details => setOpen(details.open),
    onInputValueChange: details => {
      if (details.reason !== "input-change") return;
      onQueryChange(details.inputValue);
      setCursor(caretOf(inputRef.current, details.inputValue.length));
      if (details.inputValue) setOpen(true);
    },
    onValueChange: details => {
      const item = details.items[0] as Suggestion | undefined;
      if (item) insertSuggestion(item);
    },
  });

  useLayoutEffect(() => {
    if (highlightRef.current && inputRef.current) {
      highlightRef.current.scrollLeft = inputRef.current.scrollLeft;
    }
  }, [query, cursor]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const original = input.setSelectionRange.bind(input);
    originalSetSelectionRange.current = original;
    input.setSelectionRange = (start, end, direction) => {
      if (
        !forceSelection.current &&
        input.ownerDocument.activeElement === input &&
        start === input.value.length &&
        end === input.value.length
      ) {
        return;
      }
      original(start, end, direction);
    };
    return () => {
      input.setSelectionRange = original;
      originalSetSelectionRange.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const position = pendingCursor.current;
    if (position === null) return;
    pendingCursor.current = null;
    const input = inputRef.current;
    if (!input) return;
    const restore = () => {
      input.focus();
      setSelection(input, position, position);
      setCursor(position);
    };
    restore();
    const frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [query]);

  useHotkeys({
    commands: [
      {
        id: "focus-search",
        hotkey: "mod+k",
        action: focusInput,
        options: { enableOnFormTags: true },
      },
      { id: "focus-search-slash", hotkey: "/", action: focusInput },
    ],
  });

  function setSelection(input: HTMLInputElement, start: number, end: number): void {
    forceSelection.current = true;
    try {
      (originalSetSelectionRange.current ?? input.setSelectionRange.bind(input))(start, end);
    } finally {
      forceSelection.current = false;
    }
  }

  function focusInput(): void {
    inputRef.current?.focus();
    inputRef.current?.select();
  }

  function selectSpan(start: number, end: number): void {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    setSelection(input, start, end);
    setCursor(start);
  }

  useImperativeHandle(ref, () => ({ selectSpan, focus: focusInput }));

  function updateCursor(): number {
    const input = inputRef.current;
    const position = caretOf(input, query.length);
    setCursor(position);
    if (highlightRef.current && input) {
      highlightRef.current.scrollLeft = input.scrollLeft;
    }
    return position;
  }

  function insertSuggestion(suggestion: Suggestion): void {
    const input = inputRef.current;
    applySuggestion(input?.value ?? query, caretOf(input, cursor), suggestion);
  }

  function applySuggestion(value: string, position: number, suggestion: Suggestion): void {
    const insertion = insertSuggestionAt(value, position, suggestion);
    const span = suggestion.kind === "recent" ? { start: 0, end: value.length } : suggestionSpan(value, position);
    if (insertNative(span.start, span.end, suggestion.insertText)) {
      setCursor(span.start + suggestion.insertText.length);
      setOpen(true);
      return;
    }
    pendingCursor.current = insertion.cursor;
    combobox.setInputValue(insertion.query, "script");
    onQueryChange(insertion.query);
    // Keep the list and the mobile keyboard alive so completions can be chained.
    inputRef.current?.focus();
    setOpen(true);
  }

  /** A native edit keeps the completion on the browser's undo stack. */
  function insertNative(start: number, end: number, text: string): boolean {
    const input = inputRef.current;
    if (!input) return false;
    input.focus();
    setSelection(input, start, end);
    if (typeof document.execCommand !== "function" || !document.execCommand("insertText", false, text)) return false;
    onQueryChange(input.value);
    return true;
  }

  // Ark clears its highlight when the suggestions update, so fall back to the first item for Enter.
  function acceptHighlightedSuggestion(): boolean {
    const input = inputRef.current;
    const value = input?.value ?? query;
    const position = caretOf(input, cursor);
    const items = engine.suggest({ query: value, cursor: position, recent });
    if (items.length === 0) return false;
    const highlighted = items.find(item => item.id === combobox.highlightedValue) ?? items[0];
    if (!highlighted) return false;
    applySuggestion(value, position, highlighted);
    return true;
  }

  function appendSnippet(text: string): void {
    const insertion = appendSnippetAt(query, text);
    pendingCursor.current = insertion.cursor;
    combobox.setInputValue(insertion.query, "script");
    onQueryChange(insertion.query);
  }

  function suggestionContent(item: Suggestion): ReactNode {
    return (
      <>
        <span className={`suggestion-kind kind-${item.kind}`}>{kindLabel(item.kind, t)}</span>
        <Combobox.ItemText className="suggestion-label">
          <Highlight text={item.label} needle={needle} />
        </Combobox.ItemText>
        {item.detail && <span className="suggestion-detail">{item.detail}</span>}
        {item.kind === "recent" && (
          <button
            type="button"
            className="suggestion-remove"
            aria-label={t("search.removeRecent", { query: item.label })}
            onPointerDown={event => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={event => {
              event.preventDefault();
              event.stopPropagation();
              onRemoveRecent(item.label);
              inputRef.current?.focus();
            }}
          >
            <X size={12} />
          </button>
        )}
      </>
    );
  }

  const suggestionsFooter = (
    <div className="suggestion-footer">
      <span>{t("search.hint.navigate")}</span>
      <span>{t("search.hint.insert")}</span>
      <span>{t("search.hint.close")}</span>
    </div>
  );

  const examples = EXAMPLES[dataset.name];

  return (
    <div className="search-bar">
      <Combobox.RootProvider value={combobox}>
        <Combobox.Control className={`search-control${error ? " has-error" : ""}`}>
          <div className="search-editor">
            <div className="search-highlight" ref={highlightRef} aria-hidden>
              <QueryHighlight query={query} tokens={tokens} error={error} fields={fields} engine={engine} />
            </div>
            <Combobox.Input
              ref={inputRef}
              className="search-input"
              aria-label={t("search.label", { dataset: t(`dataset.${dataset.name}.title`) })}
              aria-invalid={Boolean(error)}
              maxLength={MAX_QUERY_LENGTH}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              placeholder={t("search.placeholder")}
              onFocus={() => {
                setCursor(caretOf(inputRef.current, query.length));
                onFocusChange(true);
                if (suggestions.length > 0) setOpen(true);
              }}
              onBlur={() => onFocusChange(false)}
              onSelect={updateCursor}
              onClick={() => {
                updateCursor();
                setOpen(true);
              }}
              onKeyUp={updateCursor}
              onScroll={() => {
                if (highlightRef.current && inputRef.current) {
                  highlightRef.current.scrollLeft = inputRef.current.scrollLeft;
                }
              }}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  const value = inputRef.current?.value ?? query;
                  if ((open || value !== query) && acceptHighlightedSuggestion()) {
                    event.preventDefault();
                    return;
                  }
                }
                if (event.key === "Escape") {
                  if (open) {
                    setOpen(false);
                    event.preventDefault();
                  } else if (query) {
                    combobox.setInputValue("", "clear-trigger");
                    onQueryChange("");
                    setCursor(0);
                    event.preventDefault();
                  } else {
                    inputRef.current?.blur();
                  }
                }
              }}
            />
          </div>
          {query ? (
            <Tooltip.Root positioning={{ placement: "bottom", strategy: "fixed" }}>
              <Tooltip.Trigger asChild>
                <button
                  type="button"
                  className="icon-btn search-clear"
                  aria-label={t("search.clear")}
                  onPointerDown={event => event.preventDefault()}
                  onClick={() => {
                    combobox.setInputValue("", "clear-trigger");
                    onQueryChange("");
                    setCursor(0);
                    setOpen(false);
                    inputRef.current?.focus();
                  }}
                >
                  <X size={15} />
                </button>
              </Tooltip.Trigger>
              <Portal>
                <Tooltip.Positioner className="tooltip-positioner">
                  <Tooltip.Content className="tooltip">{t("search.clear")}</Tooltip.Content>
                </Tooltip.Positioner>
              </Portal>
            </Tooltip.Root>
          ) : (
            <kbd className="search-shortcut">/</kbd>
          )}
          <SearchHelp
            dataset={dataset}
            referenceDataset={referenceDataset}
            engine={engine}
            examples={examples}
            onInsert={appendSnippet}
            onExample={value => {
              pendingCursor.current = value.length;
              combobox.setInputValue(value, "script");
              onQueryChange(value);
              setCursor(value.length);
            }}
          />
        </Combobox.Control>

        {open && (
          <Portal>
            <Combobox.Positioner className="suggestion-positioner">
              <Combobox.Content className="suggestions-panel">
                {suggestions.length === 0 ? (
                  <Combobox.Empty className="suggestion-empty">{t("search.empty")}</Combobox.Empty>
                ) : longList ? (
                  <>
                    <div
                      className="suggestion-scroll"
                      ref={scrollRef}
                      role={longGroup ? "group" : undefined}
                      aria-label={longGroup ?? undefined}
                    >
                      <div className="suggestion-track" style={{ height: virtualizer.getTotalSize() }}>
                        {virtualizer.getVirtualItems().map(virtualItem => {
                          const row = rows[virtualItem.index]!;
                          const style = { transform: `translateY(${virtualItem.start}px)` };
                          return row.kind === "group" ? (
                            <div
                              key={row.key}
                              data-index={virtualItem.index}
                              ref={virtualizer.measureElement}
                              className="suggestion-group-label suggestion-virtual-row"
                              aria-hidden
                              style={style}
                            >
                              {row.group} ({row.total})
                            </div>
                          ) : (
                            <Combobox.Item
                              key={row.key}
                              item={row.item}
                              className="suggestion-item suggestion-virtual-row"
                              data-index={virtualItem.index}
                              ref={virtualizer.measureElement}
                              aria-setsize={suggestions.length}
                              aria-posinset={row.index + 1}
                              style={style}
                            >
                              {suggestionContent(row.item)}
                            </Combobox.Item>
                          );
                        })}
                      </div>
                    </div>
                    {suggestionsFooter}
                  </>
                ) : (
                  <>
                    <div className="suggestion-scroll" ref={scrollRef}>
                      {collection.group().map(([group, items]) => (
                        <Combobox.ItemGroup className="suggestion-group" key={group}>
                          <Combobox.ItemGroupLabel className="suggestion-group-label">
                            {group} ({items[0]?.groupTotal ?? items.length})
                          </Combobox.ItemGroupLabel>
                          {items.map(item => (
                            <Combobox.Item className="suggestion-item" item={item} key={item.id}>
                              {suggestionContent(item)}
                            </Combobox.Item>
                          ))}
                        </Combobox.ItemGroup>
                      ))}
                    </div>
                    {suggestionsFooter}
                  </>
                )}
              </Combobox.Content>
            </Combobox.Positioner>
          </Portal>
        )}
      </Combobox.RootProvider>
    </div>
  );
});

/** The caret is the selection's end, so a selected word suggests for that word rather than its empty prefix. */
function caretOf(input: HTMLInputElement | null, fallback: number): number {
  return input?.selectionEnd ?? fallback;
}

function kindLabel(kind: Suggestion["kind"], t: (key: MessageKey) => string): string {
  switch (kind) {
    case "field":
      return t("search.kind.field");
    case "operator":
      return t("search.kind.operator");
    case "value":
      return t("search.kind.value");
    case "keyword":
      return t("search.kind.keyword");
    case "term":
      return t("search.kind.term");
    case "recent":
      return t("search.kind.recent");
  }
}

function Highlight({ text, needle }: { text: string; needle: string }): ReactNode {
  if (!needle) return text;
  const index = text.toLowerCase().indexOf(needle.toLowerCase());
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + needle.length)}</mark>
      {text.slice(index + needle.length)}
    </>
  );
}
