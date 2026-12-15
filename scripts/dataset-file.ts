import type { PropertyKind } from "minecraft-data-extractor";

import type { ManifestVersion } from "#lib/dataset.ts";
import type { ValueKind } from "#lib/query/types.ts";

interface StoredField {
  key: string;
  kind: ValueKind;
  nullable: boolean;
  /** String values the field accepts besides its kind, such as sticky's `partial`. */
  literals?: readonly string[];
  /** A numeric field whose values may be fixed numbers or unions of exact values and `[min, max]` intervals. */
  range?: boolean;
  /** Some rows store a state-keyed map instead of a scalar. */
  conditional?: boolean;
  label?: string;
  unit?: string;
}

export interface StoredProperty {
  name: string;
  unit?: string;
  /** The extractor's declared value shape, so the app does not have to infer it from rows. */
  kind?: PropertyKind;
  /** The value may be a condition map keyed by block or entity state. */
  conditional?: boolean;
  /** The numeric value may be a union of exact values and `[min, max]` intervals. */
  range?: boolean;
  /** String literals the value may take in addition to `kind`. */
  literals?: readonly string[];
}

interface DatasetFile {
  version: string;
  fields: StoredField[];
  mapColors?: Record<string, string>;
  rows: Record<string, unknown>[];
}

function isMissing(value: unknown): value is null | undefined {
  return value === null || value === undefined;
}

interface MinecraftVersion {
  id: string;
  type: "release" | "snapshot" | "old_beta" | "old_alpha";
  releaseTime?: string;
}

export interface MinecraftVersionManifest {
  latest: { release: string; snapshot: string };
  versions: MinecraftVersion[];
}

/** Newest first by stored release date, with undated entries after dated ones. */
export function sortVersions(versions: readonly ManifestVersion[]): ManifestVersion[] {
  const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  return versions.toSorted((left, right) => {
    const leftTime = left.released ? Date.parse(left.released) : Number.NaN;
    const rightTime = right.released ? Date.parse(right.released) : Number.NaN;
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return rightTime - leftTime;
    if (Number.isFinite(leftTime) !== Number.isFinite(rightTime)) return Number.isFinite(leftTime) ? -1 : 1;
    return collator.compare(right.id, left.id);
  });
}

/** Newest release, falling back to the newest version when no release is stored. */
export function pickLatest(versions: readonly ManifestVersion[]): string | undefined {
  const sorted = sortVersions(versions);
  return (sorted.find(version => version.type === "release") ?? sorted[0])?.id;
}

/** Snapshots other than `keep`: the build keeps a single snapshot in the manifest. */
export function staleSnapshots(versions: readonly ManifestVersion[], keep: string): ManifestVersion[] {
  return versions.filter(version => version.id !== keep && version.type === "snapshot");
}

/** Maps a `--version` value to an id in Mojang's list, or undefined when it is not a known version. */
export function resolveVersionInput(value: string, manifest: MinecraftVersionManifest): string | undefined {
  const lower = value.toLowerCase();
  if (lower === "latest" || lower === "release") return manifest.latest.release;
  if (lower === "snapshot") return manifest.latest.snapshot;
  return manifest.versions.some(version => version.id === value) ? value : undefined;
}

function inferKind(values: unknown[]): ValueKind {
  const kinds = new Set<string>();
  for (const value of values) {
    if (isMissing(value)) continue;
    kinds.add(Array.isArray(value) ? "array" : typeof value === "object" ? "object" : typeof value);
  }
  if (kinds.size === 0) return "mixed";
  if (kinds.size === 1) return [...kinds][0] as ValueKind;
  return "mixed";
}

/** The app's kind for a declared property; conditional maps keep their leaf kind. */
function declaredKind(property: StoredProperty): ValueKind | undefined {
  if (!property.kind) return undefined;
  if (property.kind === "string[]" || property.kind === "number[]") return "array";
  return property.kind;
}

/**
 * Builds the JSON payload served to the browser: rows plus the field
 * descriptors and map colors that used to live in Parquet file metadata.
 */
export function buildDatasetFile(
  rows: Record<string, unknown>[],
  order: string[],
  metadata: { version: string; mapColors?: Record<string, string>; properties?: Record<string, StoredProperty> },
): DatasetFile {
  const fields: StoredField[] = [];
  for (const key of order) {
    const values = rows.map(row => row[key]).filter(value => !isMissing(value));
    if (values.length === 0) continue;
    const property = metadata.properties?.[key];
    fields.push({
      key,
      // A range field is numeric even when its stored values are intervals.
      kind: property?.range ? "number" : (property && declaredKind(property)) || inferKind(values),
      nullable: values.length !== rows.length,
      ...(property?.literals ? { literals: property.literals } : {}),
      ...(property?.range ? { range: true } : {}),
      ...(property?.conditional ? { conditional: true } : {}),
      ...(property ? { label: property.name, unit: property.unit } : {}),
    });
  }

  return {
    version: metadata.version,
    fields,
    ...(metadata.mapColors ? { mapColors: metadata.mapColors } : {}),
    rows,
  };
}
