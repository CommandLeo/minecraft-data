import { getCollator } from "#i18n/core.ts";
import type { FamilyMember, Row } from "#lib/data-types.ts";

/** Maps every block tag to the blocks that carry it. */
export function indexBlockTags(rows: readonly Row[]): Map<string, FamilyMember[]> {
  const tags = new Map<string, FamilyMember[]>();

  for (const row of rows) {
    if (typeof row.id !== "string" || typeof row.name !== "string" || !Array.isArray(row.blockTags)) continue;
    for (const tag of row.blockTags) {
      if (typeof tag !== "string") continue;
      const members = tags.get(tag);
      if (members) members.push({ id: row.id, name: row.name });
      else tags.set(tag, [{ id: row.id, name: row.name }]);
    }
  }

  for (const [tag, members] of tags) {
    tags.set(
      tag,
      members.toSorted((left, right) => getCollator().compare(left.name, right.name)),
    );
  }
  return tags;
}
