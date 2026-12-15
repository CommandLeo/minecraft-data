import type { FamilyMember, Row } from "#lib/data-types.ts";
import { familyMemberRow, familyQueryRow, rebuildFamilyRow } from "#lib/families.ts";
import { matchesCompiledFilters, queryFieldKeys, type CompiledFilter } from "#lib/filters.ts";
import { stateMatchedRow } from "#lib/query/conditional-state.ts";
import { evaluateQuery, type QueryContext } from "#lib/query/evaluate.ts";
import type { QueryNode } from "#lib/query/types.ts";

export interface ResolveRowsInput {
  rows: readonly Row[];
  ast: QueryNode | null;
  filters: CompiledFilter[];
  fieldKeys: readonly string[];
  context: QueryContext;
  /** The row with hidden conditional branches filtered to the selected values, or the row itself. */
  filter(row: Row): Row;
  /** Flat dataset rows by id, so family members resolve to their own row. */
  byId: ReadonlyMap<string, Row>;
  /** Prune each row to the conditional branches matching the query; off while hidden branches stay searchable. */
  pruneStates: boolean;
}

interface ResolvedRows {
  /** Rows passing the filters and query. */
  filteredRows: Row[];
  /** The rows the table renders: pruned to the matching conditional state when pruning. */
  displayRows: Row[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Only rows that actually hold a conditional value for a mentioned field can be pruned. */
function needsPruning(row: Row, fields: readonly string[]): boolean {
  for (const field of fields) {
    if (isRecord(row[field])) return true;
  }
  return false;
}

/** A member as a flat row, plus the same row with the displayed family label as its name. */
function memberCandidates(
  row: Row,
  member: FamilyMember,
  byId: ReadonlyMap<string, Row>,
  referencesName: boolean,
): Row[] {
  const flat = byId.get(member.id) ?? familyMemberRow(row, member);
  if (!referencesName || flat.name === row.name) return [flat];
  return [flat, familyQueryRow(row, member, flat)];
}

/** Every grouped row reduced to the state that satisfies the query, or null when no single state does. */
function matchStates(
  rows: readonly Row[],
  ast: QueryNode,
  filters: CompiledFilter[],
  fieldKeys: readonly string[],
  context: QueryContext,
  filterRow: (row: Row) => Row,
  byId: ReadonlyMap<string, Row>,
): Map<Row, Row | null> {
  const referenced = new Set(queryFieldKeys(ast));
  const pruneKeys = fieldKeys.filter(field => referenced.has(field));
  const referencesName = referenced.has("name") || filters.some(filter => filter.field.key === "name");
  const matched = new Map<Row, Row | null>();

  for (const row of rows) {
    if (row.family) {
      const members: Row[] = [];
      for (const member of row.family.members) {
        for (const candidate of memberCandidates(row, member, byId, referencesName)) {
          if (!matchesCompiledFilters(candidate, filters)) continue;
          const base = filterRow(candidate);
          // Any-leaf matching is a cheap necessary condition before enumerating states.
          if (!evaluateQuery(ast, base, context)) continue;
          const pruned = needsPruning(base, pruneKeys) ? stateMatchedRow(base, pruneKeys, ast, context) : base;
          if (pruned) {
            members.push(pruned.name === member.name ? pruned : { ...pruned, name: member.name });
            break;
          }
        }
      }
      if (members.length > 0) matched.set(row, rebuildFamilyRow(row, members));
      continue;
    }

    if (!matchesCompiledFilters(row, filters)) continue;
    const base = filterRow(row);
    // Any-leaf matching is a cheap necessary condition before enumerating states.
    if (!evaluateQuery(ast, base, context)) continue;
    matched.set(row, needsPruning(base, pruneKeys) ? stateMatchedRow(base, pruneKeys, ast, context) : base);
  }
  return matched;
}

export function resolveRows(input: ResolveRowsInput): ResolvedRows {
  const { rows, ast, filters, fieldKeys, context, filter, byId, pruneStates } = input;
  const stateRows = ast && pruneStates ? matchStates(rows, ast, filters, fieldKeys, context, filter, byId) : null;

  const filteredRows = rows.filter(row => {
    if (stateRows) return Boolean(stateRows.get(row));
    if (!matchesCompiledFilters(row, filters)) return false;
    return !ast || evaluateQuery(ast, filter(row), context);
  });

  if (!stateRows) return { filteredRows, displayRows: filteredRows };
  return {
    filteredRows,
    displayRows: filteredRows.flatMap(row => {
      const matched = stateRows.get(row);
      return matched ? [matched] : [];
    }),
  };
}

interface MemberFilterInput {
  grouped: boolean;
  /** Off while hidden conditional branches stay searchable: every member variant is shown. */
  filterMembers: boolean;
  ast: QueryNode | null;
  filters: CompiledFilter[];
  context: QueryContext;
  filter(row: Row): Row;
}

/** Picks the family member variants that pass the query and filters, or undefined when none are hidden. */
export function memberFilterFor(input: MemberFilterInput): ((row: Row, member: FamilyMember) => boolean) | undefined {
  const { grouped, filterMembers, ast, filters, context, filter } = input;
  if (!grouped || !filterMembers || (!ast && filters.length === 0)) return undefined;
  const referencesName =
    (ast ? queryFieldKeys(ast).includes("name") : false) || filters.some(item => item.field.key === "name");

  return (row, member) => {
    const flat = familyMemberRow(row, member);
    const candidates = referencesName && flat.name !== row.name ? [flat, familyQueryRow(row, member, flat)] : [flat];
    return candidates.some(
      candidate =>
        (!ast || evaluateQuery(ast, filter(candidate), context)) && matchesCompiledFilters(candidate, filters),
    );
  };
}
