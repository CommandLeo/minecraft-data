import type { FamilyMember, FieldInfo, Row } from "#lib/data-types.ts";
import { familyMemberRow, familyQueryRow } from "#lib/families.ts";

/** A row reduced to the visible fields, dropping app-only keys like family and rowKey. */
export function exportRow(row: Row, fields: readonly FieldInfo[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    const value = row[field.key];
    if (value !== undefined) result[field.key] = value;
  }
  return result;
}

interface ExportRowsOptions {
  /** The row with hidden conditional branches filtered to the selected values, or the row itself. */
  filter(row: Row): Row;
  /** Flat dataset rows by id, so family members export their own row. */
  byId: ReadonlyMap<string, Row>;
  /** Keep only the family members passing the query and filters. */
  memberFilter?: (row: Row, member: FamilyMember) => boolean;
  /** Reduce a flat row to the branches matching the query, or null when no state matches. */
  prune?(row: Row): Row | null;
}

/** Rows as exported JSON: grouped families expand to one entry per visible member. */
export function exportRows(
  rows: readonly Row[],
  fields: readonly FieldInfo[],
  options: ExportRowsOptions,
): Record<string, unknown>[] {
  return rows.flatMap(row => {
    if (!row.family) return [exportRow(options.filter(row), fields)];
    return row.family.members
      .filter(member => !options.memberFilter || options.memberFilter(row, member))
      .flatMap(member => {
        const flat = options.byId.get(member.id) ?? familyMemberRow(row, member);
        const candidates = flat.name === row.name ? [flat] : [flat, familyQueryRow(row, member, flat)];
        for (const candidate of candidates) {
          // The table shows the matching conditional state, so export that rather than every branch.
          const filtered = options.filter(candidate);
          const pruned = options.prune ? options.prune(filtered) : filtered;
          if (!pruned) continue;
          return [exportRow(pruned.name === member.name ? pruned : { ...pruned, name: member.name }, fields)];
        }
        return [];
      });
  });
}
