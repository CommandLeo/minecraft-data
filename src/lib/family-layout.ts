import { buildConditionalRows, groupConditionalRows } from "#lib/conditional.ts";
import type { FamilyInfo, FamilyMember, FieldInfo, Row } from "#lib/data-types.ts";
import { hasSelectedFacet } from "#lib/facets.ts";

export interface VariantGroup {
  paths: string[][];
  value: unknown;
}

export interface FamilyFieldLayout {
  key: string;
  stateDepth: number;
  groups: Map<string, VariantGroup[]>;
  signatures?: Map<string, string>;
}

export interface FamilyBlock {
  member: FamilyMember;
  start: number;
  span: number;
}

export interface FamilyRowLayout {
  totalRows: number;
  blocks: FamilyBlock[];
  fields: Map<string, FamilyFieldLayout>;
  filtered: boolean;
}

interface FamilyMemberSelection {
  /** Members the row renders, or every member when the filter removes all of them. */
  members: FamilyMember[];
  /** Members whose names render, or undefined when a shared value is family-wide. */
  labeled?: FamilyMember[];
}

/** One source for which family members render and whether their names distinguish a shared value. */
export function selectFamilyMembers(
  family: FamilyInfo,
  memberFilter?: (member: FamilyMember) => boolean,
): FamilyMemberSelection {
  const filtered = memberFilter ? family.members.filter(memberFilter) : family.members;
  const members = filtered.length > 0 ? filtered : family.members;
  const filteredDown = Boolean(family.filtered) || members.length < family.members.length;
  return { members, labeled: filteredDown ? members : undefined };
}

/** Builds a shared row plan so every property's variants line up. */
export function layoutFamilyRow(
  row: Row,
  fields: FieldInfo[],
  selectedFilters: Record<string, ReadonlySet<string>>,
  memberFilter?: (member: FamilyMember) => boolean,
): FamilyRowLayout | null {
  const family = row.family;
  if (!family) return null;

  const { members, labeled } = selectFamilyMembers(family, memberFilter);
  const isFiltered = labeled !== undefined;
  const variantFields = new Set(family.variantFields ?? []);
  const fieldLayouts = new Map<string, FamilyFieldLayout>();

  for (const field of fields) {
    if (field.key === "name") continue;

    // The id column lists one id per member, so it forces one row per member even when every
    // visible property value is shared across the family.
    if (field.key === "id") {
      const groups = new Map<string, VariantGroup[]>();
      for (const member of members) {
        groups.set(member.name, [{ paths: [], value: member.id }]);
      }
      fieldLayouts.set(field.key, { key: field.key, stateDepth: 0, groups });
      continue;
    }

    const aggregate = row[field.key];
    if (variantFields.has(field.key)) {
      if (!aggregate || typeof aggregate !== "object" || Array.isArray(aggregate)) continue;

      const groups = new Map<string, VariantGroup[]>();
      const signatures = new Map<string, string>();
      for (const member of members) {
        const value = (aggregate as Record<string, unknown>)[member.name];
        groups.set(member.name, groupsForValue(value, field.key, selectedFilters[field.key], field.range));
        signatures.set(member.name, JSON.stringify(value) ?? "undefined");
      }

      const stateDepth = Math.max(
        0,
        ...[...groups.values()].flatMap(fieldGroups =>
          fieldGroups.flatMap(group => group.paths.map(path => path.length)),
        ),
      );
      fieldLayouts.set(field.key, { key: field.key, stateDepth, groups, signatures });
      continue;
    }

    // Shared scalar values are repeated per variant so every property column lines up.
    if (aggregate !== null && typeof aggregate === "object") continue;
    const groups = new Map<string, VariantGroup[]>();
    for (const member of members) {
      groups.set(member.name, [{ paths: [], value: aggregate }]);
    }
    fieldLayouts.set(field.key, { key: field.key, stateDepth: 0, groups });
  }

  const blocks: FamilyBlock[] = [];
  // Member names only render when a field has multiple values or the family is filtered;
  // otherwise one block represents members whose visible values are all identical.
  const showNames =
    fieldLayouts.size > 0 &&
    (isFiltered ||
      [...fieldLayouts.values()].some(layout => {
        if (layout.stateDepth > 0) return true;
        const first = JSON.stringify(layout.groups.get(members[0]!.name) ?? []);
        return members.some(member => JSON.stringify(layout.groups.get(member.name) ?? []) !== first);
      }));

  let start = 0;
  for (const member of members) {
    let span = 1;
    for (const layout of fieldLayouts.values()) {
      const groups = layout.groups.get(member.name) ?? [];
      const rows = groups.reduce((sum, group) => sum + groupRowCount(group), 0);
      span = Math.max(span, rows);
    }
    blocks.push({ member, start, span });
    start += span;
    if (!showNames) break;
  }

  return {
    totalRows: start,
    blocks,
    fields: fieldLayouts,
    filtered: isFiltered,
  };
}

function groupRowCount(group: VariantGroup): number {
  return Math.max(1, group.paths.length);
}

/** Stretches a field's groups to fill the block; compressed layouts leave the rest empty. */
export function groupRowSpans(groups: VariantGroup[], totalRows: number, compress = false): number[] {
  const counts = groups.map(groupRowCount);
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0 || totalRows <= total) return counts;

  // Compression leaves the leftover rows of the block empty instead of growing a cell.
  if (compress) return counts;

  const scaled = counts.map(count => (count * totalRows) / total);
  const spans = scaled.map(Math.floor);
  let remaining = totalRows - spans.reduce((sum, span) => sum + span, 0);
  const order = scaled
    .map((span, index) => ({ index, fraction: span - Math.floor(span) }))
    .toSorted((left, right) => right.fraction - left.fraction || left.index - right.index);

  for (let index = 0; remaining > 0; index = (index + 1) % order.length) {
    const target = order[index]!.index;
    spans[target] = (spans[target] ?? 0) + 1;
    remaining -= 1;
  }
  return spans;
}

/** Splits a group's row span across its condition paths; compressed paths stay one row each. */
export function pathRowSpans(span: number, pathCount: number, compress = false): number[] {
  if (compress) return Array.from({ length: pathCount }, () => 1);

  const base = Math.floor(span / pathCount);
  const extra = span % pathCount;
  return Array.from({ length: pathCount }, (_, index) => base + (index < extra ? 1 : 0));
}

function groupsForValue(
  value: unknown,
  fieldKey: string,
  selected?: ReadonlySet<string>,
  range = false,
): VariantGroup[] {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const rows = buildConditionalRows(value as Record<string, unknown>).filter(row =>
      hasSelectedFacet(row.value, selected, range, fieldKey),
    );
    return rows.length > 0 ? groupConditionalRows(rows) : [{ paths: [], value: undefined }];
  }

  if (selected && !hasSelectedFacet(value, selected, range, fieldKey)) return [{ paths: [], value: undefined }];
  return [{ paths: [], value }];
}
