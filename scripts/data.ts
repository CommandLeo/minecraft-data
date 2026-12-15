import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import zlib from "node:zlib";

import { BLOCK_PROPERTIES, ENTITY_PROPERTIES, ITEM_PROPERTIES, extractAll } from "minecraft-data-extractor";

import { DATASETS, type DatasetName } from "#data/fields.ts";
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
  build                   extract a version and update the manifest (a snapshot replaces the previous one)
  list [--json]           list versions in the manifest
  remove <version>        delete a version and its files
  set-latest <version>    make an existing version the default
  help                    show this help

Options:
  --version <id>         data version (default: ${DEFAULT_DATA_VERSION})
  --cache-dir <dir>      extractor cache (default: $${CACHE_ENV} or .cache)
  --lang <locale>        block and item names (default: en_us)
  --silent               suppress extractor progress
  --json                 with list, print the manifest as JSON
  --help                 show this help`;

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
    lang: { type: "string", default: "en_us" },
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
  return Object.values(version.datasets).filter((relative): relative is string => typeof relative === "string");
}

function versionSize(version: ManifestVersion): number {
  let size = 0;
  for (const relative of datasetFiles(version)) {
    const file = path.join(outDir, relative);
    if (fs.existsSync(file)) size += fs.statSync(file).size;
  }
  return size;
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
    const dir = path.dirname(target);
    if (dir !== outDir && fs.existsSync(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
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

function updateManifest(version: string, entries: ManifestEntry[], versionManifest: MinecraftVersionManifest): void {
  const manifest = readManifest();
  let entry = manifest.versions.find(candidate => candidate.id === version);
  if (!entry) {
    entry = { id: version, datasets: {} };
    manifest.versions.push(entry);
  }
  for (const item of entries) entry.datasets[item.dataset] = item.path;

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

async function build(): Promise<void> {
  const cacheDir = resolve(values["cache-dir"]!);
  const versionManifest = await loadVersionManifest(cacheDir);
  const requested = values.version ?? DEFAULT_DATA_VERSION;
  const resolvedVersion = resolveVersionInput(requested, versionManifest);
  if (!resolvedVersion) throw new Error(`Unknown Minecraft version ${requested}. Check ${VERSION_MANIFEST_URL}.`);
  console.log(`Extracting Minecraft ${resolvedVersion} (cache: ${cacheDir})`);

  const result = await extractAll({
    version: resolvedVersion,
    cacheDir,
    lang: values.lang,
    silent: values.silent,
  });
  const version = result.version;

  const { blocks, items, entities, mapColors } = result.data;
  const datasets = { blocks, items, entities } as const;
  const manifestEntries: ManifestEntry[] = [];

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

  updateManifest(version, manifestEntries, versionManifest);
  if (versionManifest.versions.find(candidate => candidate.id === version)?.type === "snapshot")
    pruneSnapshots(version);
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
