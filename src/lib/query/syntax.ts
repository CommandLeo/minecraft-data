import type { QueryValue, Token } from "#lib/query/types.ts";

/** Long enough for real filters, short enough to keep parsing and URLs bounded. */
export const MAX_QUERY_LENGTH = 2000;

export const KEYWORDS = ["AND", "OR", "NOT", "IN"] as const;
type Keyword = (typeof KEYWORDS)[number];

const KEYWORD_SET = new Set<string>(KEYWORDS);
const LITERAL_VALUES = new Map<string, QueryValue>([
  ["true", true],
  ["false", false],
  ["null", null],
]);
const RESERVED_WORDS = new Set<string>([...KEYWORDS.map(keyword => keyword.toLowerCase()), ...LITERAL_VALUES.keys()]);

export function normalizeFieldName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function isKeywordWord(value: string): value is Keyword {
  return KEYWORD_SET.has(value.toUpperCase());
}

export function isKeywordToken(token: Token | undefined, keyword: string): boolean {
  return token?.type === "ident" && token.value.toUpperCase() === keyword;
}

export function literalValue(value: string): QueryValue | undefined {
  return LITERAL_VALUES.get(value.toLowerCase());
}

export function isLiteralWord(value: string): boolean {
  return LITERAL_VALUES.has(value.toLowerCase());
}

/** A bare word is only valid when it is not a keyword or literal. */
export function formatQueryValue(value: QueryValue): string {
  if (value === null) return "null";
  if (typeof value !== "string") return String(value);
  if (/^[A-Za-z0-9_:/.-]+$/.test(value) && !RESERVED_WORDS.has(value.toLowerCase())) return value;
  return JSON.stringify(value);
}

/** A token that can begin a fresh expression, including a unary NOT. */
export function isExpressionStart(token: Token | undefined): boolean {
  if (!token) return false;
  if (token.type === "lparen" || token.type === "string" || token.type === "number") return true;
  if (token.type !== "ident") return false;
  return !isKeywordToken(token, "AND") && !isKeywordToken(token, "OR") && !isKeywordToken(token, "IN");
}

/** The field token before the nearest IN, used by values after `IN [` and inside lists. */
export function fieldBeforeList<T>(
  tokens: readonly Token[],
  index: number,
  fields: ReadonlyMap<string, T>,
): T | undefined {
  for (let previous = index - 1; previous >= 0; previous--) {
    const token = tokens[previous];
    if (!isKeywordToken(token, "IN")) continue;
    const field = tokens[previous - 1];
    return field?.type === "ident" ? fields.get(normalizeFieldName(field.value)) : undefined;
  }
  return undefined;
}
