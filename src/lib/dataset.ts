import { DEFAULT_COLUMNS, fallbackLabel, getFieldMeta, type DatasetName } from "#data/fields.ts";
import { t } from "#i18n/core.ts";
import { defaultDefinition } from "#i18n/locales.ts";
import type { Dataset, EmojiSets, FieldInfo, Row } from "#lib/data-types.ts";
import { facetLeaves } from "#lib/facets.ts";
import type { NameMaps } from "#lib/names.ts";
import type { ValueKind } from "#lib/query/types.ts";
import { indexBlockTags } from "#lib/tags.ts";

export interface ManifestVersion {
  id: string;
  /** Mojang's version type and release time, stored by the build so the data tools work offline. */
  type?: "release" | "snapshot" | "old_beta" | "old_alpha";
  released?: string;
  datasets: Partial<Record<DatasetName, string>>;
  /** UI locale to its name-map file, relative to the data directory. */
  names?: Record<string, string>;
}

export interface Manifest {
  latest: string;
  versions: ManifestVersion[];
}

interface DatasetFile {
  version: string;
  fields: StoredField[];
  mapColors?: Record<string, string>;
  rows: Record<string, unknown>[];
}

interface StoredField {
  key: string;
  kind: ValueKind;
  nullable: boolean;
  /** String values the field accepts besides its kind, such as sticky's `partial`. */
  literals?: readonly string[];
  /** A numeric field whose values may be unions of exact values and `[min, max]` intervals. */
  range?: boolean;
  /** Some rows store a state-keyed map instead of a scalar. */
  conditional?: boolean;
  label?: string;
  unit?: string;
}

const BASE = import.meta.env.BASE_URL.replace(/\/?$/, "/");
const EMOJI_BASE = `${BASE}emojis/`;
const manifestCache: { promise: Promise<Manifest> | null } = { promise: null };
const DATASET_CACHE_LIMIT = 4;
const datasetCache = new Map<string, Promise<Dataset>>();
const namesCache = new Map<string, Promise<NameMaps | null>>();
const resolvedNames = new Map<string, NameMaps | null>();
const emojiCache: { promise: Promise<EmojiSets> | null } = { promise: null };
let activeDatasetVersion: string | null = null;

function dataUrl(path: string): string {
  return `${BASE}data/${path}`;
}

function emojiUrls(names: Record<string, string> | undefined, base: string): Record<string, string> {
  return Object.fromEntries(Object.entries(names ?? {}).map(([id, emoji]) => [id, `${base}${emoji}.png`]));
}

type EmojiManifest = {
  blocks?: Record<string, string>;
  items?: Record<string, string>;
  entities?: Record<string, string>;
};

function fetchEmojiManifest(url: string): Promise<EmojiManifest> {
  return fetch(url)
    .then(async response => {
      if (!response.ok) return {};
      return (await response.json()) as EmojiManifest;
    })
    .catch(() => ({}));
}

/** The universal block, item and entity emoji maps, shared by every data version. */
export function loadEmojis(): Promise<EmojiSets> {
  if (!emojiCache.promise) {
    emojiCache.promise = Promise.all([
      fetchEmojiManifest(`${EMOJI_BASE}manifest.json`),
      fetchEmojiManifest(`${EMOJI_BASE}entities/manifest.json`),
    ]).then(([main, entity]) => ({
      blocks: emojiUrls(main.blocks, EMOJI_BASE),
      items: emojiUrls(main.items, EMOJI_BASE),
      // Entity sprites are linked from the wiki, so their values are already full URLs.
      entities: entity.entities ?? {},
    }));
  }
  return emojiCache.promise;
}

export function loadManifest(): Promise<Manifest> {
  if (!manifestCache.promise) {
    manifestCache.promise = fetch(dataUrl("manifest.json"))
      .then(async response => {
        if (!response.ok) throw new Error(t("error.manifestLoad", { status: response.status }));
        return (await response.json()) as Manifest;
      })
      .catch(error => {
        manifestCache.promise = null;
        throw error;
      });
  }
  return manifestCache.promise;
}

/** The name maps for a version and UI locale; English, absent entries and failed loads return null. */
export function loadNames(version: string, locale: string): Promise<NameMaps | null> {
  if (locale === defaultDefinition.locale) return Promise.resolve(null);
  const key = `${version}:${locale}`;
  let promise = namesCache.get(key);
  if (promise) return promise;

  promise = fetchNames(version, locale)
    .catch(error => {
      console.error(`Could not load names for ${version} (${locale}):`, error);
      namesCache.delete(key);
      return null;
    })
    .then(names => {
      resolvedNames.set(key, names);
      return names;
    });
  namesCache.set(key, promise);
  return promise;
}

/** Resolved name maps for synchronous reads; undefined while the load is still pending. */
export function loadedNames(version: string, locale: string): NameMaps | null | undefined {
  return resolvedNames.get(`${version}:${locale}`);
}

/** Remembers the open data version so a language switch can load its names before activating. */
export function setActiveDatasetVersion(version: string): void {
  activeDatasetVersion = version;
}

/** Loads names for the open version before a locale switch; English and missing versions do nothing. */
export async function preloadActiveNames(locale: string): Promise<void> {
  if (activeDatasetVersion) await loadNames(activeDatasetVersion, locale);
}

async function fetchNames(version: string, locale: string): Promise<NameMaps | null> {
  const manifest = await loadManifest();
  const relative = manifest.versions.find(entry => entry.id === version)?.names?.[locale];
  if (!relative) return null;
  const response = await fetch(dataUrl(relative));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as NameMaps;
}

export function loadDataset(version: string, name: DatasetName, path: string): Promise<Dataset> {
  const key = `${version}:${name}`;
  let promise = datasetCache.get(key);
  if (promise) {
    // Refresh insertion order so the current version is the last evicted.
    datasetCache.delete(key);
    datasetCache.set(key, promise);
    return promise;
  }

  promise = fetchDataset(version, name, path).catch(error => {
    datasetCache.delete(key);
    throw error;
  });
  datasetCache.set(key, promise);
  while (datasetCache.size > DATASET_CACHE_LIMIT) {
    const oldest = datasetCache.keys().next().value;
    if (oldest === undefined) break;
    datasetCache.delete(oldest);
  }
  return promise;
}

async function fetchDataset(version: string, name: DatasetName, path: string): Promise<Dataset> {
  // Emoji manifests are shared by every dataset; overlap them with the dataset download.
  const emojiPromise = loadEmojis();
  const response = await fetch(dataUrl(path));
  if (!response.ok) throw new Error(t("error.datasetLoad", { dataset: name, version, status: response.status }));
  const file = (await response.json()) as DatasetFile;
  if (!Array.isArray(file.fields) || !Array.isArray(file.rows)) {
    throw new Error(t("error.datasetShape", { dataset: name, version }));
  }

  const fields = file.fields.map(field => toFieldInfo(name, field, file.rows)).toSorted(compareFieldOrder);
  const nullable = file.fields.filter(field => field.nullable);
  const emojiSets = await emojiPromise;
  const emojis = emojiSets[name];

  const rows: Row[] = file.rows.map((raw, index) => {
    for (const field of nullable) {
      // Placement conditions distinguish null (could not summarize) from [] (no restriction).
      if (raw[field.key] === null && field.key !== "placementConditions") delete raw[field.key];
    }
    if (typeof raw.id !== "string") raw.id = String(raw.id ?? index);
    return raw as Row;
  });

  return {
    name,
    version: file.version ?? version,
    rows,
    fields,
    facets: new Map(),
    mapColors: file.mapColors ?? {},
    emojis,
    emojiSets,
    tagBlocks: name === "blocks" ? indexBlockTags(rows) : new Map(),
  };
}

/** Declared fields first, then unknown keys; ASCII comparison keeps ties locale-independent. */
function compareFieldOrder(a: FieldInfo, b: FieldInfo): number {
  const order = (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER);
  if (order !== 0) return order;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/** Older data files omit `literals`; infer the extra string values so the kind stays what it is. */
function fieldLiterals(stored: StoredField, rows: Record<string, unknown>[]): readonly string[] | undefined {
  // shortcut: only string extras are inferred; a boolean field holding numbers would still reject them.
  if (stored.literals?.length || (stored.kind !== "boolean" && stored.kind !== "number")) return stored.literals;
  const literals = new Set<string>();
  for (const row of rows) {
    for (const leaf of facetLeaves(row[stored.key], false, stored.key)) {
      if (typeof leaf === "string") literals.add(leaf);
    }
  }
  return literals.size > 0 ? [...literals] : undefined;
}

function toFieldInfo(dataset: DatasetName, stored: StoredField, rows: Record<string, unknown>[]): FieldInfo {
  const meta = getFieldMeta(dataset, stored.key);
  const defaults: readonly string[] = DEFAULT_COLUMNS[dataset];
  const defaultIndex = defaults.indexOf(stored.key);
  return {
    ...meta,
    key: stored.key,
    label: stored.label ?? fallbackLabel(stored.key),
    unit: stored.unit,
    kind: stored.kind,
    literals: fieldLiterals(stored, rows),
    range: stored.range,
    conditional: stored.conditional,
    nullable: stored.nullable,
    defaultOrder: defaultIndex === -1 ? undefined : defaultIndex,
    emoji: stored.key === "name",
  };
}
