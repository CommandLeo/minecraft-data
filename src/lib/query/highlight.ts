import type { FieldInfo } from "#lib/data-types.ts";
import type { SuggestionEngine } from "#lib/query/suggest.ts";
import { isSupportTerm } from "#lib/query/support.ts";
import { fieldBeforeList, isKeywordWord, isLiteralWord, normalizeFieldName } from "#lib/query/syntax.ts";
import type { Token } from "#lib/query/types.ts";

export function tokenClass(
  token: Token,
  tokens: Token[],
  index: number,
  fields: Map<string, FieldInfo>,
  engine: SuggestionEngine,
): string {
  if (token.type === "string") {
    return isKnownValue(token, tokens, index, fields, engine) ? "tok-string" : "tok-text";
  }
  if (token.type === "number") return "tok-number";
  if (token.type === "op") return "tok-op";
  if (
    token.type === "lparen" ||
    token.type === "rparen" ||
    token.type === "lbracket" ||
    token.type === "rbracket" ||
    token.type === "comma"
  ) {
    return "tok-punct";
  }
  if (token.type === "invalid") return "tok-error";
  if (token.type === "ident") {
    if (isKeywordWord(token.value)) return "tok-keyword";
    if (isLiteralWord(token.value)) return "tok-literal";
    if (isSupportTerm(token.value)) return "tok-function";
    if (isValuePosition(tokens[index - 1])) {
      return isKnownValue(token, tokens, index, fields, engine) ? "tok-value" : "tok-text";
    }
    if (fields.has(normalizeFieldName(token.value))) return "tok-field";
    return "tok-text";
  }
  return "tok-text";
}

// Colored values are ones the data can contain; unknown values stay plain text.
function isKnownValue(
  token: Token,
  tokens: Token[],
  index: number,
  fields: Map<string, FieldInfo>,
  engine: SuggestionEngine,
): boolean {
  const previous = tokens[index - 1];

  if (previous?.type === "ident" && isSupportTerm(previous.value)) return engine.hasBlock(token.value);

  let field: FieldInfo | undefined;
  if (previous?.type === "op") {
    // Substrings and numeric thresholds do not need to exist as values.
    if (previous.value !== "=" && previous.value !== "!=") return true;
    const fieldToken = tokens[index - 2];
    if (fieldToken?.type === "ident") field = fields.get(normalizeFieldName(fieldToken.value));
  } else if (previous?.type === "lbracket" || previous?.type === "comma") {
    field = fieldBeforeList(tokens, index, fields);
  }

  return !field || engine.hasValue(field, token.value);
}

function isValuePosition(previous: Token | undefined): boolean {
  if (!previous) return false;
  if (previous.type === "op" || previous.type === "lbracket" || previous.type === "comma") return true;
  if (previous.type === "ident" && isSupportTerm(previous.value)) return true;
  return previous.type === "ident" && previous.value.toUpperCase() === "IN";
}
