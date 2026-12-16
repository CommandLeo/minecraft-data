import type { DatasetName } from "#data/fields.ts";
import type { Dataset, Facet } from "#lib/data-types.ts";

export interface NameMaps {
  blocks: Record<string, string>;
  items: Record<string, string>;
  entities: Record<string, string>;
}

const WALL_BANNER_SUFFIX = "_wall_banner";

/** The display name for an entry id, falling back to the canonical English name. */
export function localizedName(
  dataset: DatasetName,
  id: string,
  names: NameMaps | null | undefined,
  fallback: string,
): string {
  if (!names) return fallback;
  if (dataset === "blocks") {
    const direct = names.blocks[id];
    if (direct !== undefined) return direct;
    if (id.endsWith(WALL_BANNER_SUFFIX)) {
      const standing = names.blocks[id.slice(0, -WALL_BANNER_SUFFIX.length) + "_banner"];
      if (standing !== undefined) return standing;
    }
    return fallback;
  }
  if (dataset === "items") return names.items[id] ?? names.blocks[id] ?? fallback;
  return names.entities[id] ?? fallback;
}

/** Facet labels for the name field, keeping keys and raw values canonical for filters and queries. */
export function localizeNameFacet(dataset: Dataset, facet: Facet, names: NameMaps | null | undefined): Facet {
  if (!names || facet.values.length === 0) return facet;
  const labels = new Map<string, string>();
  for (const row of dataset.rows) {
    if (typeof row.id !== "string" || typeof row.name !== "string") continue;
    labels.set(row.name, localizedName(dataset.name, row.id, names, row.name));
  }
  return {
    values: facet.values.map(value =>
      typeof value.value === "string" ? { ...value, label: labels.get(value.value) ?? value.label } : value,
    ),
  };
}
