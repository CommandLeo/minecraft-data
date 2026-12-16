import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import zlib from "node:zlib";

import {
  BLOCK_PROPERTIES,
  ENTITY_PROPERTIES,
  ITEM_PROPERTIES,
  extractAll,
  extractNames,
  type ExtractNamesIds,
  type LanguageNames,
} from "minecraft-data-extractor";

import { DATASETS, type DatasetName } from "#data/fields.ts";
import { LOCALES, defaultDefinition } from "#i18n/locales.ts";
import type { Manifest, ManifestVersion } from "#lib/dataset.ts";
import {
  buildDatasetFile,
  pickLatest,
  resolveVersionInput,
  sortVersions,
  staleSnapshots,
  type MinecraftVersionManifest,
  type StoredProperty,
} from "#scripts/dataset-file.ts";

const VERSION_MANIFEST_URL = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

const PROPERTIES: Record<DatasetName, Record<string, StoredProperty>> = {
  blocks: BLOCK_PROPERTIES,
  items: ITEM_PROPERTIES,
  entities: ENTITY_PROPERTIES,
};

const DEFAULT_DATA_VERSION = "latest";
const CACHE_ENV = "MINECRAFT_DATA_CACHE_DIR";
const PROGRAM = path.basename(process.argv[1] ?? "data").replace(/\.[^.]+$/, "");

const HELP = `Minecraft data builder

Usage:
  ${PROGRAM} <command> [options]

Commands:
  build                   extract versions and update the manifest (a snapshot replaces the previous one)
  names                   regenerate name maps for stored versions
  list [--json]           list versions in the manifest
  remove <version>        delete a version and its files
  set-latest <version>    make an existing version the default
  help                    show this help

Options:
  --version <ids>        comma-separated versions, or "all" (build default: ${DEFAULT_DATA_VERSION}; names default: all stored)
  --locale <tags>        comma-separated non-default UI locales for names (default: all registered)
  --cache-dir <dir>      extractor cache (default: $${CACHE_ENV} or .cache)
  --silent               suppress extractor progress
  --json                 with list, print the manifest as JSON
  --help                 show this help`;

const DEFAULT_UI_LOCALES = LOCALES.filter(entry => entry.locale !== defaultDefinition.locale).map(
  entry => entry.locale,
);

interface ManifestEntry {
  dataset: DatasetName;
  path: string;
}

const root = path.resolve(import.meta.dirname, "..");
const defaultCacheDir = process.env[CACHE_ENV] ?? path.join(root, ".cache");

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    version: { type: "string" },
    "cache-dir": { type: "string", default: defaultCacheDir },
    locale: { type: "string" },
    silent: { type: "boolean", default: false },
    json: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

const outDir = path.join(root, "public", "data");
const manifestPath = path.join(outDir, "manifest.json");

function resolve(value: string): string {
  return path.isAbsolute(value) ? value : path.resolve(root, value);
}

function readManifest(): Manifest {
  if (!fs.existsSync(manifestPath)) return { latest: "", versions: [] };
  return JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
}

function writeManifest(manifest: Manifest): void {
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

function datasetFiles(version: ManifestVersion): string[] {
  const datasets = Object.values(version.datasets).filter(
    (relative): relative is string => typeof relative === "string",
  );
  return [...datasets, ...Object.values(version.names ?? {})];
}

function versionSize(version: ManifestVersion): number {
  let size = 0;
  for (const relative of datasetFiles(version)) {
    const file = path.join(outDir, relative);
    if (fs.existsSync(file)) size += fs.statSync(file).size;
  }
  return size;
}

function splitList(value: string): string[] {
  const parts = value.split(",").map(part => part.trim());
  if (parts.some(part => part === "")) throw new Error(`Invalid list "${value}": empty entry.`);
  return [...new Set(parts)];
}

function minecraftLanguage(locale: string): string {
  return locale.toLowerCase().replaceAll("-", "_");
}

function selectedLocales(value: string | undefined): string[] {
  if (value === undefined) return DEFAULT_UI_LOCALES;
  const locales = splitList(value);
  for (const locale of locales) {
    if (!DEFAULT_UI_LOCALES.includes(locale)) {
      const available = DEFAULT_UI_LOCALES.join(", ") || "(none)";
      throw new Error(`Unknown name locale "${locale}". Registered non-default locales: ${available}.`);
    }
  }
  return locales;
}

function writeNamesFile(version: string, locale: string, names: LanguageNames): string {
  const relative = path.posix.join(version, "names", `${locale}.json`);
  const target = path.join(outDir, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const json = JSON.stringify(names);
  fs.writeFileSync(target, json);
  console.log(
    `Names ${version} [${locale}]: ${Object.keys(names.blocks).length.toLocaleString()} blocks · ` +
      `${Object.keys(names.items).length.toLocaleString()} items · ` +
      `${Object.keys(names.entities).length.toLocaleString()} entities · ${formatBytes(Buffer.byteLength(json))}`,
  );
  return relative;
}

function pruneNameFiles(version: string, locales: readonly string[]): void {
  const dir = path.join(outDir, version, "names");
  if (!fs.existsSync(dir)) return;
  const keep = new Set(locales.map(locale => `${locale}.json`));
  for (const file of fs.readdirSync(dir)) {
    if (!keep.has(file)) fs.rmSync(path.join(dir, file), { recursive: true, force: true });
  }
  if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}

async function extractNameFiles(
  version: string,
  ids: ExtractNamesIds,
  locales: readonly string[],
  cacheDir: string,
): Promise<Record<string, string>> {
  if (locales.length === 0) return {};
  const codes = locales.map(minecraftLanguage);
  const result = await extractNames({ version, langs: codes, cacheDir, ids, silent: values.silent });
  const entries: Record<string, string> = {};
  for (const [index, locale] of locales.entries()) {
    const code = codes[index]!;
    const names = result.languages[code];
    if (!names) throw new Error(`The extractor returned no names for ${locale} (${code}) at ${version}.`);
    entries[locale] = writeNamesFile(version, locale, names);
  }
  return entries;
}

function pad(text: string, length: number): string {
  return text.padEnd(length);
}

function listVersions(): void {
  const manifest = readManifest();
  if (values.json) {
    console.log(JSON.stringify(manifest, null, 2));
    return;
  }
  if (manifest.versions.length === 0) {
    console.log(`No versions in ${manifestPath}.`);
    return;
  }

  const rows = manifest.versions.map(version => ({
    marker: version.id === manifest.latest ? "*" : " ",
    id: version.id,
    type: version.type ?? "-",
    released: version.released?.slice(0, 10) ?? "-",
    datasets: Object.keys(version.datasets).join(", ") || "-",
    size: formatBytes(versionSize(version)),
  }));
  const width = (key: "id" | "type" | "released" | "datasets") => Math.max(...rows.map(row => row[key].length));
  console.log(`Versions in ${manifestPath} (latest: ${manifest.latest || "none"})\n`);
  for (const row of rows) {
    console.log(
      `${row.marker} ${pad(row.id, width("id"))}  ${pad(row.type, width("type"))}  ` +
        `${pad(row.released, width("released"))}  ${pad(row.datasets, width("datasets"))}  ${row.size}`,
    );
  }
}

function removeVersion(id: string): void {
  const manifest = readManifest();
  const entry = manifest.versions.find(version => version.id === id);
  if (!entry) throw new Error(`Version ${id} is not listed in ${manifestPath}.`);

  const removed: string[] = [];
  for (const relative of datasetFiles(entry)) {
    const target = path.resolve(outDir, relative);
    if (target !== outDir && !target.startsWith(`${outDir}${path.sep}`)) {
      throw new Error(`Refusing to remove ${target}: outside ${outDir}.`);
    }
    if (fs.existsSync(target)) {
      fs.rmSync(target, { force: true });
      removed.push(relative);
    }
    const outPrefix = `${outDir}${path.sep}`;
    let dir = path.dirname(target);
    while (dir !== outDir && dir.startsWith(outPrefix) && fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
      fs.rmdirSync(dir);
      dir = path.dirname(dir);
    }
  }

  manifest.versions = manifest.versions.filter(version => version.id !== id);
  if (!manifest.versions.some(version => version.id === manifest.latest)) {
    manifest.latest = pickLatest(manifest.versions) ?? "";
  }
  writeManifest(manifest);
  console.log(`Removed ${id}${removed.length > 0 ? ` (${removed.join(", ")})` : ""}.`);
  console.log(`Latest is now ${manifest.latest || "none"}.`);
}

function setLatest(id: string): void {
  const manifest = readManifest();
  if (!manifest.versions.some(version => version.id === id)) {
    throw new Error(`Version ${id} is not listed in ${manifestPath}.`);
  }
  manifest.latest = id;
  writeManifest(manifest);
  console.log(`Latest is now ${id}.`);
}

async function loadVersionManifest(cacheDir: string): Promise<MinecraftVersionManifest> {
  try {
    const response = await fetch(VERSION_MANIFEST_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as MinecraftVersionManifest;
  } catch (error) {
    // The extractor keeps a copy here, so cached builds still work without a network.
    const cached = path.join(cacheDir, "version_manifest_v2.json");
    if (fs.existsSync(cached)) {
      return JSON.parse(fs.readFileSync(cached, "utf8")) as MinecraftVersionManifest;
    }
    throw new Error(
      `Could not load the Minecraft version list (${error instanceof Error ? error.message : String(error)}).`,
      { cause: error },
    );
  }
}

function updateManifest(
  version: string,
  entries: ManifestEntry[],
  versionManifest: MinecraftVersionManifest,
  names: Record<string, string> = {},
): void {
  const manifest = readManifest();
  let entry = manifest.versions.find(candidate => candidate.id === version);
  if (!entry) {
    entry = { id: version, datasets: {} };
    manifest.versions.push(entry);
  }
  for (const item of entries) entry.datasets[item.dataset] = item.path;
  if (Object.keys(names).length > 0) entry.names = names;
  else delete entry.names;

  // Keep Mojang's type and release date in the manifest so the other commands need no network.
  for (const local of manifest.versions) {
    const known = versionManifest.versions.find(candidate => candidate.id === local.id);
    if (!known) continue;
    local.type = known.type;
    if (known.releaseTime) local.released = known.releaseTime;
  }

  manifest.versions = sortVersions(manifest.versions);
  manifest.latest = pickLatest(manifest.versions) ?? version;
  writeManifest(manifest);
  console.log(`Manifest: latest is ${manifest.latest}.`);
}

function pruneSnapshots(keep: string): void {
  for (const version of staleSnapshots(readManifest().versions, keep)) removeVersion(version.id);
}

function updateManifestNames(id: string, names: Record<string, string>): void {
  const manifest = readManifest();
  const entry = manifest.versions.find(version => version.id === id);
  if (!entry) throw new Error(`Version ${id} is not listed in ${manifestPath}.`);
  entry.names = { ...entry.names, ...names };
  writeManifest(manifest);
}

function manifestVersion(id: string): ManifestVersion {
  const manifest = readManifest();
  const entry = manifest.versions.find(version => version.id === id);
  if (!entry) {
    const available = manifest.versions.map(version => version.id).join(", ") || "(none)";
    throw new Error(`Version ${id} is not listed in ${manifestPath}. Stored versions: ${available}.`);
  }
  return entry;
}

function storedVersions(value: string | undefined): ManifestVersion[] {
  const manifest = readManifest();
  if (value === undefined) return manifest.versions;
  const tokens = splitList(value);
  if (tokens.length === 1 && tokens[0] === "all") return manifest.versions;
  if (tokens.includes("all")) throw new Error('"all" must be used alone.');
  return tokens.map(manifestVersion);
}

function storedIds(version: ManifestVersion): Record<DatasetName, string[]> {
  const ids: Record<DatasetName, string[]> = { blocks: [], items: [], entities: [] };
  for (const dataset of ["blocks", "items", "entities"] as const) {
    const relative = version.datasets[dataset];
    if (!relative) {
      throw new Error(
        `Version ${version.id} has no ${dataset} dataset. Run "bun run data build --version ${version.id}" first.`,
      );
    }
    const file = path.join(outDir, relative);
    if (!fs.existsSync(file)) {
      throw new Error(`Missing ${relative}. Run "bun run data build --version ${version.id}" first.`);
    }
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { rows?: Array<{ id?: unknown }> };
    ids[dataset] = (parsed.rows ?? []).map(row => row.id).filter((id): id is string => typeof id === "string");
  }
  return ids;
}

async function generateNames(): Promise<void> {
  const cacheDir = resolve(values["cache-dir"]!);
  const locales = selectedLocales(values.locale);
  const versions = storedVersions(values.version);
  if (versions.length === 0) throw new Error(`No versions in ${manifestPath}. Run "bun run data build" first.`);
  if (locales.length === 0) {
    console.log("No non-default UI locales registered; nothing to generate.");
    return;
  }
  for (const version of versions) {
    // Version metadata is written after each version, so the loop stays sequential.
    // oxlint-disable-next-line no-await-in-loop
    const entries = await extractNameFiles(version.id, storedIds(version), locales, cacheDir);
    updateManifestNames(version.id, entries);
  }
}

async function buildVersion(
  resolvedVersion: string,
  versionManifest: MinecraftVersionManifest,
  cacheDir: string,
): Promise<void> {
  console.log(`Extracting Minecraft ${resolvedVersion} (cache: ${cacheDir})`);

  const result = await extractAll({
    version: resolvedVersion,
    cacheDir,
    silent: values.silent,
  });
  const version = result.version;

  const { blocks, items, entities, mapColors } = result.data;
  const datasets = { blocks, items, entities } as const;
  const manifestEntries: ManifestEntry[] = [];
  const ids: Record<DatasetName, string[]> = { blocks: [], items: [], entities: [] };

  for (const dataset of ["blocks", "items", "entities"] as const) {
    const rows = datasets[dataset] as unknown as Record<string, unknown>[];
    if (rows.length === 0) throw new Error(`The extractor returned no ${dataset}`);
    const sourceSize = Buffer.byteLength(JSON.stringify(rows));

    const properties = PROPERTIES[dataset];
    const known = Object.keys(properties);
    const seen = new Set(known);
    const extra: string[] = [];
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        if (!seen.has(key)) {
          seen.add(key);
          extra.push(key);
        }
      }
    }
    const order = [...known, ...extra];

    const file = buildDatasetFile(rows, order, {
      version,
      mapColors: dataset === "blocks" ? mapColors : undefined,
      properties,
    });
    const json = JSON.stringify(file);
    const relative = path.posix.join(version, `${dataset}.json`);
    const target = path.join(outDir, version, `${dataset}.json`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, json);
    manifestEntries.push({ dataset, path: relative });
    ids[dataset] = rows.map(row => row.id).filter((id): id is string => typeof id === "string");

    const brotliSize = zlib.brotliCompressSync(json, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
    }).byteLength;
    const zstdSize = zlib.zstdCompressSync(json, {
      params: { [zlib.constants.ZSTD_c_compressionLevel]: 19 },
    }).byteLength;
    const title = DATASETS[dataset].title;
    console.log(
      `${title}: ${rows.length.toLocaleString()} rows · ${file.fields.length} fields · ` +
        `${formatBytes(sourceSize)} JSON → ${formatBytes(brotliSize)} brotli · ${formatBytes(zstdSize)} zstd`,
    );
  }

  const names = await extractNameFiles(version, ids, DEFAULT_UI_LOCALES, cacheDir);
  pruneNameFiles(version, DEFAULT_UI_LOCALES);
  updateManifest(version, manifestEntries, versionManifest, names);
}

async function build(): Promise<void> {
  const cacheDir = resolve(values["cache-dir"]!);
  const versionManifest = await loadVersionManifest(cacheDir);
  const tokens = splitList(values.version ?? DEFAULT_DATA_VERSION);
  let versions: string[];
  if (tokens.length === 1 && tokens[0] === "all") {
    versions = readManifest().versions.map(version => version.id);
    if (versions.length === 0) throw new Error(`No versions in ${manifestPath}. Pass --version <id>.`);
  } else {
    if (tokens.includes("all")) throw new Error('"all" must be used alone.');
    versions = tokens.map(token => {
      const resolved = resolveVersionInput(token, versionManifest);
      if (!resolved) throw new Error(`Unknown Minecraft version ${token}. Check ${VERSION_MANIFEST_URL}.`);
      return resolved;
    });
  }
  versions = [...new Set(versions)];

  let lastSnapshot: string | undefined;
  for (const resolvedVersion of versions) {
    // Extractions share the cache and manifest, and snapshots are pruned once after the batch.
    // oxlint-disable-next-line no-await-in-loop
    await buildVersion(resolvedVersion, versionManifest, cacheDir);
    if (versionManifest.versions.find(candidate => candidate.id === resolvedVersion)?.type === "snapshot") {
      lastSnapshot = resolvedVersion;
    }
  }
  if (lastSnapshot) pruneSnapshots(lastSnapshot);
}

function formatBytes(bytes: number): string {
  return bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function requireArgument(command: string, argument: string | undefined): string {
  if (argument === undefined) throw new Error(`Usage: ${PROGRAM} ${command} <version>`);
  return argument;
}

function rejectArgument(command: string, argument: string | undefined): void {
  if (argument !== undefined) throw new Error(`${PROGRAM} ${command} takes no arguments.`);
}

const [command, argument, ...rest] = positionals;
if (rest.length > 0) throw new Error(`Unexpected argument ${rest[0]}.`);

if (values.help || command === "help" || command === undefined) {
  console.log(HELP);
} else if (command === "build") {
  rejectArgument(command, argument);
  await build();
} else if (command === "names") {
  rejectArgument(command, argument);
  await generateNames();
} else if (command === "list") {
  rejectArgument(command, argument);
  listVersions();
} else if (command === "remove") {
  removeVersion(requireArgument(command, argument));
} else if (command === "set-latest") {
  setLatest(requireArgument(command, argument));
} else {
  throw new Error(`Unknown command "${command}". Run "${PROGRAM} help".`);
}
