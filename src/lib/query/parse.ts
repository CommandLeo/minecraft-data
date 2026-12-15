import { t } from "#i18n/core.ts";
import { operatorsForKind } from "#lib/query/operators.ts";
import { canonicalSupportTerm, isSupportTerm, normalizeId } from "#lib/query/support.ts";
import {
  isExpressionStart,
  isKeywordToken,
  isKeywordWord,
  literalValue,
  MAX_QUERY_LENGTH,
  normalizeFieldName,
} from "#lib/query/syntax.ts";
import { tokenize } from "#lib/query/tokenize.ts";
import type { InNode, ParsedQuery, QueryField, QueryNode, QueryOp, QueryValue, Token } from "#lib/query/types.ts";

class ParseFailure extends Error {
  start: number;
  end: number;
  field?: string;

  constructor(message: string, token: Token, field?: string) {
    super(message);
    this.start = token.start;
    this.end = token.end;
    this.field = field;
  }
}

interface NamedField {
  key: string;
  label?: string;
  aliases?: readonly string[];
}

/** Maps each field's key, label and aliases (normalized) to the field. */
export function buildFieldLookup<T extends NamedField>(fields: readonly T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const field of fields) {
    map.set(normalizeFieldName(field.key), field);
    if (field.label) map.set(normalizeFieldName(field.label), field);
    for (const alias of field.aliases ?? []) map.set(normalizeFieldName(alias), field);
  }
  return map;
}

interface ParseOptions {
  /** Whether a block id exists, so support terms can reject unknown blocks. */
  hasBlock?: (id: string) => boolean;
  /** Whether the dataset can hold this exact value; unknown values are a parse error. */
  valueExists?: (field: QueryField, value: QueryValue) => boolean;
}

export function parseQuery(
  input: string,
  fields: QueryField[] | Map<string, QueryField>,
  options?: ParseOptions,
): ParsedQuery {
  if (input.length > MAX_QUERY_LENGTH) {
    return {
      ast: null,
      error: {
        message: t("query.error.tooLong", { max: MAX_QUERY_LENGTH }),
        start: 0,
        end: input.length,
      },
      tokens: [],
    };
  }

  const tokens = tokenize(input);
  if (tokens.length === 0) return { ast: null, error: null, tokens };

  const fieldMap = fields instanceof Map ? fields : buildFieldLookup(fields);

  try {
    const parser = new Parser(tokens, fieldMap, options);
    const ast = parser.parse();
    return { ast, error: null, tokens };
  } catch (error) {
    if (error instanceof ParseFailure) {
      return {
        ast: null,
        error: { message: error.message, start: error.start, end: error.end, field: error.field },
        tokens,
      };
    }
    return {
      ast: null,
      error: {
        message: t("query.error.couldNotParse"),
        start: 0,
        end: input.length,
      },
      tokens,
    };
  }
}

class Parser {
  private index = 0;
  private readonly tokens: Token[];
  private readonly fields: Map<string, QueryField>;
  private readonly options: ParseOptions | undefined;

  constructor(tokens: Token[], fields: Map<string, QueryField>, options?: ParseOptions) {
    this.tokens = tokens;
    this.fields = fields;
    this.options = options;
  }

  parse(): QueryNode {
    const node = this.parseOr();
    const next = this.peek();
    if (next) {
      throw new ParseFailure(t("query.error.unexpected", { token: describeToken(next) }), next);
    }
    return node;
  }

  private parseOr(): QueryNode {
    let left = this.parseAnd();
    while (isKeywordToken(this.peek(), "OR")) {
      this.consume();
      const right = this.parseAnd();
      left = { type: "or", left, right, start: left.start, end: right.end };
    }
    return left;
  }

  private parseAnd(): QueryNode {
    let left = this.parseUnary();
    while (true) {
      const explicitAnd = isKeywordToken(this.peek(), "AND");
      if (!explicitAnd && !isExpressionStart(this.peek())) return left;
      if (explicitAnd) this.consume();
      const right = this.parseUnary();
      left = { type: "and", left, right, start: left.start, end: right.end };
    }
  }

  private parseUnary(): QueryNode {
    const token = this.peek();
    if (!token) throw new ParseFailure(t("query.error.expectedCondition"), this.lastToken());

    if (isKeywordToken(token, "NOT")) {
      this.consume();
      const operand = this.parseUnary();
      return { type: "not", operand, start: token.start, end: operand.end };
    }

    if (token.type === "lparen") {
      this.consume();
      const node = this.parseOr();
      const close = this.peek();
      if (!close || close.type !== "rparen") {
        throw new ParseFailure(t("query.error.expectedCloseParen"), close ?? this.lastToken());
      }
      this.consume();
      return node;
    }

    return this.parseAtom();
  }

  private parseAtom(): QueryNode {
    const token = this.peek();
    if (!token) throw new ParseFailure(t("query.error.expectedCondition"), this.lastToken());

    if (token.type === "ident" && isSupportTerm(token.value)) {
      return this.parseSupport(token);
    }

    if (token.type === "ident") {
      const next = this.peek(1);
      if (next && (next.type === "op" || isKeywordToken(next, "IN"))) {
        return this.parseComparison(token);
      }
      const field = this.fields.get(normalizeFieldName(token.value));
      if (field) {
        if (field.kind === "boolean") {
          this.consume();
          return {
            type: "compare",
            field: field.key,
            op: "=",
            value: true,
            start: token.start,
            end: token.end,
          };
        }
        throw new ParseFailure(t("query.error.needsOperator", { property: token.value }), token, field.key);
      }
    }

    // A logical keyword where an expression is expected (e.g. "foo AND AND bar") is not free text.
    if (token.type === "ident" && isKeywordWord(token.value)) {
      throw new ParseFailure(t("query.error.unexpected", { token: describeToken(token) }), token);
    }

    if (token.type === "ident" || token.type === "string" || token.type === "number") {
      this.consume();
      if (token.type === "string" && token.unterminated) {
        throw new ParseFailure(t("query.error.unterminatedString"), token);
      }
      return {
        type: "text",
        value: token.value,
        start: token.start,
        end: token.end,
      };
    }

    throw new ParseFailure(t("query.error.expectedPropertyOrText", { token: describeToken(token) }), token);
  }

  private parseSupport(termToken: Token): QueryNode {
    const target = this.peek(1);
    const keyword = target?.type === "ident" && isKeywordWord(target.value);
    if (!target || keyword || (target.type !== "ident" && target.type !== "string")) {
      throw new ParseFailure(t("query.error.expectedBlockId", { term: termToken.value }), target ?? termToken);
    }
    if (target.type === "string" && target.unterminated) {
      throw new ParseFailure(t("query.error.unterminatedString"), target);
    }
    const block = normalizeId(target.value);
    if (this.options?.hasBlock && !this.options.hasBlock(block)) {
      throw new ParseFailure(t("query.error.unknownBlock", { block: target.value }), target);
    }
    this.consume();
    this.consume();
    return {
      type: "support",
      term: canonicalSupportTerm(termToken.value)!,
      block,
      start: termToken.start,
      end: target.end,
    };
  }

  private parseComparison(fieldToken: Token): QueryNode {
    const field = this.resolveField(fieldToken);
    this.consume();

    if (isKeywordToken(this.peek(), "IN")) {
      this.consume();
      const open = this.peek();
      if (!open || open.type !== "lbracket") {
        throw new ParseFailure(t("query.error.expectedOpenBracketAfterIn"), open ?? this.lastToken());
      }
      this.consume();

      const values: QueryValue[] = [];
      if (this.peek()?.type !== "rbracket") {
        while (true) {
          const value = this.parseValue();
          this.validateValue(field, "=", value);
          values.push(value);
          const separator = this.peek();
          if (separator?.type === "comma") {
            this.consume();
            continue;
          }
          break;
        }
      }

      const close = this.peek();
      if (!close || close.type !== "rbracket") {
        throw new ParseFailure(t("query.error.expectedCloseBracket"), close ?? this.lastToken());
      }
      this.consume();

      const node: InNode = {
        type: "in",
        field: field.key,
        values,
        start: fieldToken.start,
        end: close.end,
      };
      return node;
    }

    const operator = this.peek();
    if (!operator || operator.type !== "op") {
      throw new ParseFailure(t("query.error.expectedOperator"), operator ?? this.lastToken());
    }
    this.consume();
    const op = operator.value as QueryOp;
    const value = this.parseValue();
    this.validateValue(field, op, value);

    return {
      type: "compare",
      field: field.key,
      op,
      value,
      start: fieldToken.start,
      end: this.previousToken().end,
    };
  }

  private parseValue(): QueryValue {
    const token = this.peek();
    if (!token) throw new ParseFailure(t("query.error.expectedValue"), this.lastToken());

    if (token.type === "number") {
      this.consume();
      return Number(token.value);
    }

    if (token.type === "string") {
      this.consume();
      if (token.unterminated) throw new ParseFailure(t("query.error.unterminatedString"), token);
      return token.value;
    }

    if (token.type === "ident") {
      this.consume();
      const literal = literalValue(token.value);
      return literal === undefined ? token.value : literal;
    }

    throw new ParseFailure(t("query.error.expectedValueFound", { token: describeToken(token) }), token);
  }

  private validateValue(field: QueryField, op: QueryOp, value: QueryValue): void {
    if (value === null) {
      if (op !== "=" && op !== "!=") {
        throw new ParseFailure(t("query.error.nullComparison"), this.previousToken(), field.key);
      }
      return;
    }

    const allowed = operatorsForKind(field.kind);

    if (!allowed.includes(op)) {
      const usage = op === "~" || op === "!~" ? t("query.error.usage.textMatching") : t("query.error.usage.comparison");
      throw new ParseFailure(
        t("query.error.notSupported", { op, field: field.key, kind: field.kind, usage }),
        this.tokenBeforeValue(),
        field.key,
      );
    }

    // A field may take string literals beyond its kind, such as sticky's `partial`.
    const literal =
      typeof value === "string" && field.literals?.some(item => item.toLowerCase() === value.toLowerCase()) === true;

    if (typeof value === "number" && field.kind !== "number" && field.kind !== "mixed" && field.kind !== "object") {
      throw new ParseFailure(
        t("query.error.expectedKind", {
          kind: field.kind === "boolean" ? "boolean" : "string",
          field: field.key,
        }),
        this.tokenBeforeValue(),
        field.key,
      );
    }

    if (typeof value === "boolean" && field.kind !== "boolean" && field.kind !== "mixed" && field.kind !== "object") {
      throw new ParseFailure(
        t("query.error.expectedKind", { kind: field.kind, field: field.key }),
        this.tokenBeforeValue(),
        field.key,
      );
    }

    if (!literal && typeof value === "string" && field.kind === "number") {
      throw new ParseFailure(t("query.error.expectedNumber", { field: field.key }), this.tokenBeforeValue(), field.key);
    }

    if (!literal && field.kind === "boolean" && typeof value !== "boolean") {
      throw new ParseFailure(
        t("query.error.expectedBoolean", { field: field.key }),
        this.tokenBeforeValue(),
        field.key,
      );
    }

    if (
      (op === "=" || op === "!=") &&
      value !== null &&
      this.options?.valueExists &&
      !this.options.valueExists(field, value)
    ) {
      throw new ParseFailure(
        t("query.error.unknownValue", { value: String(value), field: field.key }),
        this.tokenBeforeValue(),
        field.key,
      );
    }
  }

  private resolveField(token: Token): QueryField {
    const normalized = normalizeFieldName(token.value);
    const field = this.fields.get(normalized);
    if (!field) {
      throw new ParseFailure(t("query.error.unknownProperty", { property: token.value }), token, token.value);
    }
    return field;
  }

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.index + offset];
  }

  private consume(): Token {
    const token = this.tokens[this.index];
    if (!token) throw new ParseFailure(t("query.error.unexpectedEnd"), this.lastToken());
    this.index++;
    return token;
  }

  private previousToken(): Token {
    return this.tokens[this.index - 1] ?? this.lastToken();
  }

  private tokenBeforeValue(): Token {
    return this.tokens[Math.max(0, this.index - 1)] ?? this.lastToken();
  }

  private lastToken(): Token {
    return this.tokens[this.tokens.length - 1] ?? { type: "invalid", value: "", start: 0, end: 0 };
  }
}

function describeToken(token: Token): string {
  const value = token.value || t("query.error.endOfQuery");
  return `'${value}'`;
}
