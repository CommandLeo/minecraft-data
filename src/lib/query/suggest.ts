import Fuse, { type FuseResult } from "fuse.js";

import { t, type MessageKey } from "#i18n/core.ts";
import type { Dataset, Facet, FacetValue, FieldInfo } from "#lib/data-types.ts";
import { BLANK_KEY, getFacet } from "#lib/facets.ts";
import { localizeNameFacet, localizedName, type NameMaps } from "#lib/names.ts";
import { operatorsForKind } from "#lib/query/operators.ts";
import { buildFieldLookup } from "#lib/query/parse.ts";
import { isSupportTerm, normalizeId } from "#lib/query/support.ts";
import {
  fieldBeforeList,
  formatQueryValue,
  isKeywordToken,
  isKeywordWord,
  KEYWORDS,
  normalizeFieldName,
} from "#lib/query/syntax.ts";
import { tokenize } from "#lib/query/tokenize.ts";
import { SUPPORT_TERMS, type QueryOp, type SupportTerm, type Token } from "#lib/query/types.ts";
import { hasFacetValue } from "#lib/query/values.ts";

type SuggestionKind = "field" | "operator" | "value" | "keyword" | "term" | "recent";

export interface Suggestion {
  id: string;
  kind: SuggestionKind;
  group: string;
  label: string;
  detail?: string;
  insertText: string;
  /** How many entries this group has, before the menu trims the list. */
  groupTotal?: number;
}

interface SuggestionContext {
  query: string;
  cursor: number;
  recent: string[];
}

interface FieldSearchItem {
  field: FieldInfo;
  key: string;
  label: string;
  aliases: string;
}

interface BlockSearchItem {
  id: string;
  name: string;
  english: string;
}

const SUPPORT_DETAILS: Record<SupportTerm, MessageKey> = {
  supportsAbove: "suggest.support.supportsAbove",
  supportsBelow: "suggest.support.supportsBelow",
  supportsSide: "suggest.support.supportsSide",
  canBePlacedAbove: "suggest.support.canBePlacedAbove",
  canBePlacedBelow: "suggest.support.canBePlacedBelow",
  canBePlacedSide: "suggest.support.canBePlacedSide",
  canAttachTo: "suggest.support.canAttachTo",
};

const OPERATOR_LABELS: Record<QueryOp | "IN", MessageKey> = {
  "=": "suggest.operator.equals",
  "!=": "suggest.operator.notEquals",
  ">": "suggest.operator.greaterThan",
  ">=": "suggest.operator.greaterThanOrEqual",
  "<": "suggest.operator.lessThan",
  "<=": "suggest.operator.lessThanOrEqual",
  "~": "suggest.operator.contains",
  "!~": "suggest.operator.doesNotContain",
  IN: "suggest.operator.inList",
};

export class SuggestionEngine {
  private readonly dataset: Dataset;
  private readonly names: NameMaps | null;
  private readonly fieldFuse: Fuse<FieldSearchItem>;
  private readonly fieldMap: Map<string, FieldInfo>;
  private readonly defaultFields: FieldInfo[];
  private readonly valueFuses = new Map<string, Fuse<FacetValue>>();
  private readonly facets = new Map<string, Facet>();
  private readonly blocks: BlockSearchItem[] = [];
  private readonly blockIds: Set<string>;
  private readonly blockFuse: Fuse<BlockSearchItem>;

  constructor(dataset: Dataset, names: NameMaps | null = null) {
    this.dataset = dataset;
    this.names = names;
    this.fieldMap = buildFieldLookup(dataset.fields);
    this.defaultFields = dataset.fields.toSorted(
      (a, b) =>
        Number(a.defaultOrder === undefined) - Number(b.defaultOrder === undefined) ||
        (a.defaultOrder ?? 0) - (b.defaultOrder ?? 0),
    );

    this.fieldFuse = new Fuse(
      dataset.fields.map(field => ({
        field,
        key: field.key,
        label: field.label,
        aliases: (field.aliases ?? []).join(" "),
      })),
      {
        keys: ["key", "label", "aliases"],
        threshold: 0.38,
        ignoreLocation: true,
        includeScore: true,
        includeMatches: true,
        minMatchCharLength: 1,
      },
    );

    const blocks = new Map<string, string>();
    for (const row of dataset.rows) {
      const members = row.family?.members;
      if (members) {
        for (const member of members) blocks.set(member.id, member.name);
      } else if (typeof row.id === "string") {
        blocks.set(row.id, String(row.name ?? row.id));
      }
    }
    this.blocks = [...blocks].map(([id, name]) => ({
      id,
      name: localizedName(dataset.name, id, names, name),
      english: name,
    }));
    this.blockIds = new Set(this.blocks.map(block => block.id.toLowerCase()));
    this.blockFuse = new Fuse(this.blocks, {
      keys: ["id", "name", "english"],
      threshold: 0.38,
      ignoreLocation: true,
      includeScore: true,
      minMatchCharLength: 1,
    });
  }

  suggest({ query, cursor, recent }: SuggestionContext): Suggestion[] {
    const tokens = tokenize(query);
    const currentIndex = tokens.findIndex(token => cursor >= token.start && cursor <= token.end);
    const current = currentIndex >= 0 ? tokens[currentIndex] : undefined;
    const previous = currentIndex >= 0 ? tokens.slice(0, currentIndex) : tokens;
    const last = previous[previous.length - 1];
    const spanStart = current?.start ?? cursor;
    const spanEnd = current?.end ?? cursor;
    const currentText = query.slice(spanStart, Math.min(cursor, spanEnd));
    const trimmed = query.trim();

    if (!trimmed) {
      return [...this.recentSuggestions(recent), ...this.fieldSuggestions(""), ...this.supportSuggestions("")];
    }

    if (current?.type === "rparen" || current?.type === "rbracket") return [];

    if (last?.type === "ident" && isSupportTerm(last.value)) {
      return this.blockSuggestions(stripQuote(currentText));
    }

    if (current?.type === "lbracket" || current?.type === "comma") {
      const field = fieldBeforeList(tokens, currentIndex + 1, this.fieldMap);
      if (field) return this.valueSuggestions(field, "");
      return [];
    }

    if (
      isKeywordToken(last, "NOT") ||
      isKeywordToken(last, "AND") ||
      isKeywordToken(last, "OR") ||
      last?.type === "lparen"
    ) {
      // An expression starts here, so AND/OR/IN are not valid; only unary NOT is.
      return [
        ...this.fieldSuggestions(stripQuote(currentText)),
        ...this.supportSuggestions(stripQuote(currentText)),
        ...this.logicSuggestions(currentText).filter(suggestion => suggestion.label === "NOT"),
      ];
    }

    if (last?.type === "op") {
      const field = this.fieldBeforeOperator(previous, previous.length - 1);
      if (field) return this.valueSuggestions(field, stripQuote(currentText));
      const fieldToken = previous[previous.length - 2];
      if (fieldToken?.type === "ident") return this.fieldSuggestions(fieldToken.value);
      return [];
    }

    if (last?.type === "lbracket" || last?.type === "comma") {
      const field = fieldBeforeList(previous, previous.length, this.fieldMap);
      if (field) return this.valueSuggestions(field, stripQuote(currentText));
      return [];
    }

    if (last && isKeywordToken(last, "IN")) {
      return [
        {
          id: "list",
          kind: "keyword",
          group: t("suggest.group.operators"),
          label: "[",
          detail: t("suggest.detail.listOfValues"),
          insertText: "[",
        },
      ];
    }

    if (last?.type === "ident") {
      const field = this.resolveField(last.value);
      if (field) {
        if (!current || current.type === "op" || current.type === "invalid") {
          return this.operatorSuggestions(field, currentText);
        }
        if (current.type === "ident") {
          return this.operatorSuggestions(field, currentText);
        }
      }
    }

    if (last && isCompleteToken(last)) {
      return [
        ...this.logicSuggestions(currentText),
        ...this.fieldSuggestions(stripQuote(currentText)),
        ...this.supportSuggestions(stripQuote(currentText)),
      ];
    }

    if (current?.type === "ident" || current?.type === "string" || current?.type === "number" || !current) {
      if (!last) {
        return [
          ...this.logicSuggestions(stripQuote(currentText)),
          ...this.fieldSuggestions(stripQuote(currentText)),
          ...this.supportSuggestions(stripQuote(currentText)),
        ];
      }
      const field = last.type === "ident" ? this.resolveField(last.value) : undefined;
      if (field && current?.type !== "op") return this.operatorSuggestions(field, currentText);
      return [...this.fieldSuggestions(stripQuote(currentText)), ...this.supportSuggestions(stripQuote(currentText))];
    }

    return [];
  }

  fieldSuggestion(name: string): string | null {
    const field = this.searchFields(name)[0];
    return field ? (field.label ?? field.key) : null;
  }

  /** Whether the dataset actually holds this value for the field, so typos are not highlighted as values. */
  hasValue(field: FieldInfo, value: string): boolean {
    return hasFacetValue(this.dataset, field, value);
  }

  /** Whether a block id exists, for the operand of a support term. */
  hasBlock(value: string): boolean {
    return this.blockIds.has(normalizeId(value));
  }

  private recentSuggestions(recent: string[]): Suggestion[] {
    const items = recent.slice(0, 5).map((query, index) => ({
      id: `recent-${index}`,
      kind: "recent" as const,
      group: t("suggest.group.recent"),
      label: query,
      insertText: query,
    }));
    return withGroupTotal(items, recent.length);
  }

  private supportSuggestions(needle: string): Suggestion[] {
    // Block data is the only dataset with placement conditions to test.
    if (this.dataset.name !== "blocks") return [];
    const terms = SUPPORT_TERMS.filter(term => !needle || term.toLowerCase().startsWith(needle.toLowerCase()));
    return withGroupTotal(
      terms.map(term => ({
        id: `term-${term}`,
        kind: "term" as const,
        group: t("suggest.group.support"),
        label: term,
        detail: t(SUPPORT_DETAILS[term]),
        insertText: `${term} `,
      })),
      terms.length,
    );
  }

  private blockSuggestions(needle: string): Suggestion[] {
    const matches = needle ? this.blockFuse.search(needle).map(result => result.item) : this.blocks;
    return withGroupTotal(
      matches.map(block => ({
        id: `block-${block.id}`,
        kind: "value" as const,
        group: t("suggest.group.blocks"),
        label: block.id,
        detail: block.name,
        insertText: `${block.id} `,
      })),
      matches.length,
    );
  }

  private fieldSuggestions(needle: string): Suggestion[] {
    const results = needle ? this.searchFields(needle) : this.defaultFields;

    return withGroupTotal(
      results.slice(0, 8).map(field => ({
        id: `field-${field.key}`,
        kind: "field" as const,
        group: t("suggest.group.properties"),
        label: field.label,
        detail: [t(`kind.${field.kind}`), field.unit].filter(Boolean).join(" · "),
        insertText: `${field.key} `,
      })),
      results.length,
    );
  }

  private operatorSuggestions(field: FieldInfo, needle: string): Suggestion[] {
    const operators = this.operatorsFor(field).filter(
      op =>
        !needle ||
        op.toLowerCase().startsWith(needle.toLowerCase()) ||
        (op === "IN" && "in".startsWith(needle.toLowerCase())),
    );
    return withGroupTotal(
      operators.map(op => ({
        id: `op-${field.key}-${op}`,
        kind: "operator" as const,
        group: t("suggest.group.operators"),
        label: op,
        detail: t(OPERATOR_LABELS[op]),
        insertText: op === "IN" ? "IN [" : `${op} `,
      })),
      operators.length,
    );
  }

  private valueSuggestions(field: FieldInfo, needle: string): Suggestion[] {
    const values = this.facet(field).values.filter(value => value.key !== BLANK_KEY && !value.ranges);
    if (values.length === 0) {
      if (!field.nullable) return [];
      return withGroupTotal(
        [
          {
            id: `value-${field.key}-null`,
            kind: "value" as const,
            group: t("suggest.group.values"),
            label: "null",
            detail: t("suggest.detail.missingValue"),
            insertText: "null ",
          },
        ],
        1,
      );
    }

    let matches: FacetValue[];
    if (!needle) {
      matches = values;
    } else if (field.kind === "number") {
      matches = values.filter(item => item.label.toLowerCase().includes(needle.toLowerCase()));
    } else {
      matches = this.valueFuse(field)
        .search(needle)
        .map(result => result.item);
    }

    const known = matches.filter(item => item.value !== null);
    const suggestions = known.map(item => ({
      id: `value-${field.key}-${item.key}`,
      kind: "value" as const,
      group: t("suggest.group.values"),
      label: item.label,
      detail: t("suggest.detail.rows", { count: item.count }),
      insertText: `${formatQueryValue(item.value)} `,
    }));
    let total = known.length;

    if (field.nullable && (!needle || "null".startsWith(needle.toLowerCase()))) {
      suggestions.push({
        id: `value-${field.key}-null`,
        kind: "value",
        group: t("suggest.group.values"),
        label: "null",
        detail: t("suggest.detail.missingValue"),
        insertText: "null ",
      });
      total += 1;
    }

    // Boolean fields show Yes/No facets, so the literals the query language parses need their own match.
    if (needle && (field.kind === "boolean" || field.kind === "mixed")) {
      for (const literal of ["true", "false"]) {
        if (!literal.startsWith(needle.toLowerCase())) continue;
        suggestions.push({
          id: `value-${field.key}-${literal}`,
          kind: "value",
          group: t("suggest.group.values"),
          label: literal,
          detail: t("suggest.detail.boolean"),
          insertText: `${literal} `,
        });
        total += 1;
      }
    }

    return withGroupTotal(suggestions, total);
  }

  private logicSuggestions(needle: string): Suggestion[] {
    const keywords = KEYWORDS.filter(keyword => !needle || keyword.toLowerCase().startsWith(needle.toLowerCase()));
    return withGroupTotal(
      keywords.map(keyword => ({
        id: `logic-${keyword}`,
        kind: "keyword" as const,
        group: t("suggest.group.logic"),
        label: keyword,
        detail: keyword === "IN" ? t("suggest.detail.listMembership") : t("suggest.detail.booleanOperator"),
        insertText: keyword === "IN" ? "IN [" : `${keyword} `,
      })),
      keywords.length,
    );
  }

  private searchFields(needle: string): FieldInfo[] {
    return this.fieldFuse
      .search(needle)
      .filter(startsAtWord)
      .map(result => result.item.field);
  }

  private operatorsFor(field: FieldInfo): (QueryOp | "IN")[] {
    const operators = operatorsForKind(field.kind);
    if (field.kind === "number" || field.kind === "boolean") return field.range ? [...operators, "IN"] : [...operators];
    return [...operators, "IN"];
  }

  private facet(field: FieldInfo): Facet {
    let facet = this.facets.get(field.key);
    if (!facet) {
      facet = getFacet(this.dataset, field);
      if (field.key === "name") facet = localizeNameFacet(this.dataset, facet, this.names);
      this.facets.set(field.key, facet);
    }
    return facet;
  }

  private valueFuse(field: FieldInfo): Fuse<FacetValue> {
    let fuse = this.valueFuses.get(field.key);
    if (!fuse) {
      fuse = new Fuse(
        this.facet(field).values.filter(value => value.key !== BLANK_KEY && !value.ranges),
        {
          keys: ["label", { name: "value", getFn: item => (typeof item.value === "string" ? item.value : "") }],
          threshold: 0.36,
          ignoreLocation: true,
          includeScore: true,
          minMatchCharLength: 1,
        },
      );
      this.valueFuses.set(field.key, fuse);
    }
    return fuse;
  }

  private resolveField(value: string): FieldInfo | undefined {
    return this.fieldMap.get(normalizeFieldName(value));
  }

  private fieldBeforeOperator(tokens: Token[], operatorIndex: number): FieldInfo | undefined {
    const token = tokens[operatorIndex - 1];
    return token?.type === "ident" ? this.resolveField(token.value) : undefined;
  }
}

function withGroupTotal(suggestions: Suggestion[], total: number): Suggestion[] {
  return suggestions.map(suggestion => ({ ...suggestion, groupTotal: total }));
}

function isCompleteToken(token: Token): boolean {
  if (token.type === "string" || token.type === "number" || token.type === "rparen" || token.type === "rbracket")
    return true;
  if (token.type !== "ident") return false;
  return !isKeywordWord(token.value);
}

function stripQuote(value: string): string {
  return value.replace(/^["']/, "").replace(/["']$/, "");
}

// A field only matches when the needle starts a word, so "stone" no longer suggests "Conducts redstone".
function startsAtWord(result: FuseResult<FieldSearchItem>): boolean {
  return (result.matches ?? []).some(match => {
    const text = String(result.item[match.key as keyof FieldSearchItem] ?? "");
    return match.indices.some(([start]) => {
      if (start === 0) return true;
      const previous = text[start - 1] ?? "";
      const current = text[start] ?? "";
      return !/[A-Za-z0-9]/.test(previous) || (/[A-Z]/.test(current) && /[a-z]/.test(previous));
    });
  });
}

export function applySuggestion(query: string, span: { start: number; end: number }, insertText: string): string {
  return `${query.slice(0, span.start)}${insertText}${query.slice(span.end)}`;
}

interface SuggestionInsertion {
  query: string;
  cursor: number;
}

export function insertSuggestionAt(
  query: string,
  cursor: number,
  suggestion: Pick<Suggestion, "kind" | "insertText">,
): SuggestionInsertion {
  const replaceAll = suggestion.kind === "recent";
  const span = replaceAll ? { start: 0, end: query.length } : suggestionSpan(query, cursor);
  return {
    query: applySuggestion(query, span, suggestion.insertText),
    cursor: span.start + suggestion.insertText.length,
  };
}

export function appendSnippetAt(query: string, text: string): SuggestionInsertion {
  const separator = query && !query.endsWith(" ") ? " " : "";
  const next = `${query}${separator}${text}`;
  return { query: next, cursor: next.length };
}

export function suggestionSpan(query: string, cursor: number): { start: number; end: number } {
  const tokens = tokenize(query);
  // A caret at a token's start is before it; punctuation and operators are never completed.
  const token = tokens.find(
    candidate =>
      cursor > candidate.start &&
      cursor <= candidate.end &&
      (candidate.type === "ident" || candidate.type === "string" || candidate.type === "number"),
  );
  return token ? { start: token.start, end: token.end } : { start: cursor, end: cursor };
}
