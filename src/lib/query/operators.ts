import { QUERY_OPERATORS, type QueryOp, type ValueKind } from "#lib/query/types.ts";

const BOOLEAN_OPERATORS = ["=", "!="] as const satisfies readonly QueryOp[];
const COMPARISON_OPERATORS = ["=", "!=", ">", ">=", "<", "<="] as const satisfies readonly QueryOp[];
const TEXT_OPERATORS = ["=", "!=", "~", "!~"] as const satisfies readonly QueryOp[];

/** Operators accepted for a field kind; suggestions add IN for list fields. */
export function operatorsForKind(kind: ValueKind): readonly QueryOp[] {
  if (kind === "number") return COMPARISON_OPERATORS;
  if (kind === "boolean") return BOOLEAN_OPERATORS;
  if (kind === "string" || kind === "array") return TEXT_OPERATORS;
  return QUERY_OPERATORS;
}
