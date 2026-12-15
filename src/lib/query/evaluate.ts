import {
  canBePlaced,
  isPlacedTerm,
  normalizeId,
  normalizeValueText,
  supportsBlock,
  valueMatchTexts,
  type BlockLookup,
} from "#lib/query/support.ts";
import type { QueryNode, QueryOp, QueryValue, RowLike } from "#lib/query/types.ts";
import { compareRangeSet, rangeOutcomes, type NumericRanges } from "#lib/range.ts";

export interface QueryContext {
  lookupBlock?: BlockLookup;
  /** Fields whose values may be numeric sets of exact values and `[min, max]` intervals. */
  rangeFields?: ReadonlySet<string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type Leaf = string | number | boolean | NumericRanges;

function* leaves(value: unknown, range = false): Generator<Leaf> {
  if (range && typeof value === "number") {
    yield value;
    return;
  }
  // In a range field an array is always a numeric set, even when it is invalid.
  if (range && Array.isArray(value)) {
    const outcomes = rangeOutcomes(value);
    if (outcomes) yield outcomes;
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) yield* leaves(item, range);
    return;
  }
  if (isRecord(value)) {
    for (const item of Object.values(value)) yield* leaves(item, range);
    return;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    yield value;
  }
}

export function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(displayValue).join(", ");
  if (isRecord(value)) {
    return Object.entries(value)
      .map(([key, item]) => `${key}: ${displayValue(item)}`)
      .join("; ");
  }
  return String(value);
}

function equalValue(actual: unknown, target: QueryValue, field?: string, range = false): boolean {
  if (target === null) return actual === null || actual === undefined;

  for (const leaf of leaves(actual, range)) {
    if (Array.isArray(leaf)) {
      if (typeof target === "number" && compareRangeSet(leaf, "=", target)) return true;
      continue;
    }
    if (typeof target === "number" && typeof leaf === "number" && leaf === target) return true;
    if (typeof target === "boolean" && typeof leaf === "boolean" && leaf === target) return true;
    if (typeof target === "string" && typeof leaf === "string") {
      if (field === "id") {
        if (normalizeId(leaf) === normalizeId(target)) return true;
      } else if (valueMatchTexts(field ?? "", leaf).includes(normalizeValueText(target))) {
        return true;
      }
    }
  }
  return false;
}

function containsValue(actual: unknown, target: QueryValue, field?: string): boolean {
  if (target === null) return false;
  if (actual === null || actual === undefined) return false;
  if (Array.isArray(actual)) return actual.some(item => containsValue(item, target, field));
  const needle = normalizeValueText(String(target));
  if (isRecord(actual)) {
    if (normalizeValueText(displayValue(actual)).includes(needle)) return true;
    for (const leaf of leaves(actual)) {
      if (typeof leaf === "string" && valueMatchTexts(field ?? "", leaf).some(text => text.includes(needle))) {
        return true;
      }
    }
    return false;
  }
  const texts =
    typeof actual === "string" ? valueMatchTexts(field ?? "", actual) : [normalizeValueText(String(actual))];
  return texts.some(text => text.includes(needle));
}

function numericCompare(actual: unknown, target: QueryValue, op: QueryOp, range = false): boolean {
  if (typeof target !== "number") return false;
  for (const leaf of leaves(actual, range)) {
    if (Array.isArray(leaf)) {
      if (compareRangeSet(leaf, op, target)) return true;
      continue;
    }
    if (typeof leaf !== "number") continue;
    if (op === ">" && leaf > target) return true;
    if (op === ">=" && leaf >= target) return true;
    if (op === "<" && leaf < target) return true;
    if (op === "<=" && leaf <= target) return true;
  }
  return false;
}

function evaluateCompare(actual: unknown, op: QueryOp, target: QueryValue, field?: string, range = false): boolean {
  if (target === null) {
    return op === "="
      ? actual === null || actual === undefined
      : op === "!="
        ? actual !== null && actual !== undefined
        : false;
  }
  // A missing value is not equal to anything, so != and !~ keep it, matching NOT.
  if (actual === null || actual === undefined) return op === "!=" || op === "!~";

  if (op === "=") return equalValue(actual, target, field, range);
  if (op === "!=") return !equalValue(actual, target, field, range);
  if (op === "~") return containsValue(actual, target, field);
  if (op === "!~") return !containsValue(actual, target, field);
  return numericCompare(actual, target, op, range);
}

function isRangeField(field: string, context?: QueryContext): boolean {
  return context?.rangeFields?.has(field) ?? false;
}

export function evaluateQuery(node: QueryNode, row: RowLike, context?: QueryContext): boolean {
  switch (node.type) {
    case "and":
      return evaluateQuery(node.left, row, context) && evaluateQuery(node.right, row, context);
    case "or":
      return evaluateQuery(node.left, row, context) || evaluateQuery(node.right, row, context);
    case "not":
      return !evaluateQuery(node.operand, row, context);
    case "compare":
      return evaluateCompare(row[node.field], node.op, node.value, node.field, isRangeField(node.field, context));
    case "in": {
      const range = isRangeField(node.field, context);
      return node.values.some(value => evaluateCompare(row[node.field], "=", value, node.field, range));
    }
    case "support":
      if (!context?.lookupBlock) return false;
      return isPlacedTerm(node.term)
        ? canBePlaced(row, node.term, node.block, context.lookupBlock)
        : supportsBlock(row, node.term, node.block, context.lookupBlock);
    case "text":
      return matchesText(row, node.value);
  }
}

export function matchesText(row: RowLike, needle: string): boolean {
  const query = needle.toLowerCase();
  if (!query) return true;

  const threshold = query.length >= 10 ? 1 : 0;
  const values: unknown[] = [row.name, ...(Array.isArray(row.id) ? row.id : [row.id])];
  const family = row.family as { members?: { id?: unknown; name?: unknown }[] } | undefined;
  for (const member of family?.members ?? []) values.push(member.name, member.id);

  return values.some(value => typeof value === "string" && matchesFuzzy(value.toLowerCase(), query, threshold));
}

function matchesFuzzy(text: string, query: string, threshold: number): boolean {
  if (text.includes(query)) return true;
  if (threshold === 0) return false;
  return fuzzySubstringDistance(text, query) <= threshold;
}

// Minimum edit distance (with adjacent transpositions) between the query and any substring of the text.
function fuzzySubstringDistance(text: string, query: string): number {
  const width = text.length + 1;
  let twoBack = Array.from({ length: width }, () => 0);
  let previous = Array.from({ length: width }, () => 0);
  let current = Array.from({ length: width }, () => 0);

  for (let row = 1; row <= query.length; row++) {
    current[0] = row;
    const queryChar = query[row - 1];
    for (let column = 1; column <= text.length; column++) {
      const substitution = previous[column - 1]! + (queryChar === text[column - 1] ? 0 : 1);
      let distance = Math.min(current[column - 1]! + 1, previous[column]! + 1, substitution);
      if (row > 1 && column > 1 && queryChar === text[column - 2] && query[row - 2] === text[column - 1]) {
        distance = Math.min(distance, twoBack[column - 2]! + 1);
      }
      current[column] = distance;
    }
    [twoBack, previous, current] = [previous, current, twoBack];
  }

  let best = previous[0]!;
  for (let column = 1; column <= text.length; column++) best = Math.min(best, previous[column]!);
  return best;
}
