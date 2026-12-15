import type { Token } from "#lib/query/types.ts";

const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_:/.-]/;
const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;

export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let cursor = 0;

  while (cursor < input.length) {
    const character = input[cursor]!;
    if (/\s/.test(character)) {
      cursor++;
      continue;
    }

    const start = cursor;

    if (character === "(" || character === ")" || character === "[" || character === "]" || character === ",") {
      cursor++;
      tokens.push({
        type:
          character === "("
            ? "lparen"
            : character === ")"
              ? "rparen"
              : character === "["
                ? "lbracket"
                : character === "]"
                  ? "rbracket"
                  : "comma",
        value: character,
        start,
        end: cursor,
      });
      continue;
    }

    if (character === '"' || character === "'") {
      const quote = character;
      cursor++;
      let escaped = false;
      let closed = false;
      let value = "";
      while (cursor < input.length) {
        const next = input[cursor]!;
        if (escaped) {
          value += next;
          escaped = false;
          cursor++;
          continue;
        }
        if (next === "\\") {
          escaped = true;
          cursor++;
          continue;
        }
        if (next === quote) {
          closed = true;
          cursor++;
          break;
        }
        value += next;
        cursor++;
      }
      tokens.push({ type: "string", value, start, end: cursor, unterminated: !closed });
      continue;
    }

    if (character === "=" || character === "!" || character === "<" || character === ">" || character === "~") {
      const next = input[cursor + 1];
      const pair = next ? character + next : "";
      if ([">=", "<=", "!=", "!~"].includes(pair)) {
        cursor += 2;
        tokens.push({ type: "op", value: pair, start, end: cursor });
        continue;
      }
      if (character === "!") {
        cursor++;
        tokens.push({ type: "invalid", value: character, start, end: cursor });
        continue;
      }
      cursor++;
      tokens.push({ type: "op", value: character, start, end: cursor });
      continue;
    }

    if (/\d/.test(character) || (character === "-" && /\d/.test(input[cursor + 1] ?? ""))) {
      const match = input.slice(cursor).match(NUMBER);
      if (match) {
        cursor += match[0].length;
        tokens.push({ type: "number", value: match[0], start, end: cursor });
        continue;
      }
    }

    if (IDENT_START.test(character)) {
      cursor++;
      while (cursor < input.length && IDENT_PART.test(input[cursor]!)) cursor++;
      tokens.push({ type: "ident", value: input.slice(start, cursor), start, end: cursor });
      continue;
    }

    cursor++;
    tokens.push({ type: "invalid", value: character, start, end: cursor });
  }

  return tokens;
}
