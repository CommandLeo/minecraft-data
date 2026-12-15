import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { runRender } from "minecraft-emojis";

const EMOJI_SIZE = 32;
const DEFAULT_VERSION = "latest";
const CACHE_ENV = "MINECRAFT_DATA_CACHE_DIR";
const WIKI_API = "https://minecraft.wiki/api.php";
const WIKI_IMAGES = "https://minecraft.wiki/images/";
const WIKI_HEADERS = { "user-agent": "minecraft-data/1.0 (+https://github.com/CommandLeo/minecraft-data)" };
const ENTITY_DIR = "entities";
const PROGRAM = path.basename(process.argv[1] ?? "emojis").replace(/\.[^.]+$/, "");
const root = path.resolve(import.meta.dirname, "..");
const dataDir = path.join(root, "public", "data");
const emojiDir = path.join(root, "public", "emojis");
const defaultCacheDir = process.env[CACHE_ENV] ?? ".cache";

const HELP = `Minecraft emoji builder

Usage:
  ${PROGRAM} [options]

Options:
  --version <id>         emoji version (default: ${DEFAULT_VERSION})
  --cache-dir <dir>      emoji cache (default: $${CACHE_ENV} or .cache)
  --help                 show this help`;

/** One universal map for every data version; entries the emoji set does not cover stay blank. */
interface EmojiManifest {
  version: string;
  blocks: Record<string, string>;
  items: Record<string, string>;
}

interface EntityLinks {
  entities: Record<string, string>;
}

interface SpriteBucketResponse {
  bucket?: SpriteFileEntry[];
  error?: string;
}

export interface EntityReference {
  id: string;
  name: string;
}

export interface SpriteFileEntry {
  id?: string;
  file?: string;
}

/** A display name or entity id as the wiki's sprite id. */
function spriteId(value: string): string {
  return value.toLowerCase().replaceAll("_", "-").replaceAll(" ", "-");
}

/**
 * The wiki sprite URL for every entity that has one.
 * SpriteFile keeps every sprite id and alias in the `spritefile` bucket.
 */
export function linkEntitySprites(
  entities: readonly EntityReference[],
  bucket: readonly SpriteFileEntry[],
): Record<string, string> {
  const files = new Map<string, string>();
  for (const entry of bucket) {
    // Blank placeholders and other sprite sets are not entity textures.
    if (entry.id && entry.file?.startsWith("File:EntitySprite ")) files.set(entry.id, entry.file);
  }

  const links: Record<string, string> = {};
  for (const { id, name } of entities) {
    // The display name covers sprites like "Oak Boat with Chest" that the id does not spell out.
    const file = files.get(spriteId(id)) ?? files.get(spriteId(name));
    if (!file) continue;
    const fileName = file.slice("File:".length).replaceAll(" ", "_");
    links[id] = new URL(fileName, WIKI_IMAGES).href;
  }
  return links;
}

/** Every entity across the published datasets, so the links cover old and new versions. */
function readEntities(): EntityReference[] {
  const manifestPath = path.join(dataDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error('Missing public/data/manifest.json. Run "bun run data" first.');
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    versions?: { datasets?: { entities?: string } }[];
  };

  const entities = new Map<string, string>();
  for (const version of manifest.versions ?? []) {
    const relative = version.datasets?.entities;
    if (!relative) continue;
    const file = path.join(dataDir, relative);
    if (!fs.existsSync(file)) continue;
    const dataset = JSON.parse(fs.readFileSync(file, "utf8")) as { rows?: { id?: unknown; name?: unknown }[] };
    for (const row of dataset.rows ?? []) {
      if (typeof row.id !== "string" || entities.has(row.id)) continue;
      entities.set(row.id, typeof row.name === "string" ? row.name : row.id);
    }
  }

  return [...entities].toSorted(([left], [right]) => left.localeCompare(right)).map(([id, name]) => ({ id, name }));
}

/** Renders the universal block and item emojis in memory and returns the files and id maps. */
async function renderEmojis(options: {
  cacheDir: string;
  version?: string;
}): Promise<{ manifest: EmojiManifest; files: Map<string, Uint8Array> }> {
  // No `out`: the package renders in memory and writes nothing.
  const { rendered, manifest } = await runRender([], {
    size: String(EMOJI_SIZE),
    version: options.version,
    cacheDir: options.cacheDir,
    primary: true,
    items: true,
    silent: false,
  });

  const files = new Map<string, Uint8Array>();
  for (const emoji of rendered) {
    if (emoji.png) files.set(emoji.name, emoji.png);
  }

  const keepRendered = (map: Record<string, string>) =>
    Object.fromEntries(Object.entries(map).filter(([, emoji]) => files.has(emoji)));

  return {
    manifest: {
      version: manifest.minecraft,
      blocks: keepRendered(manifest.primaryEmojis),
      items: keepRendered(manifest.itemEmojis),
    },
    files,
  };
}

/** Links the wiki sprite for every entity that has one. */
async function buildEntityLinks(): Promise<EntityLinks> {
  // SpriteFile keeps every sprite id and alias in the `spritefile` bucket.
  const params = new URLSearchParams({
    action: "bucket",
    format: "json",
    query: 'bucket("spritefile").select("id","file").where("name","EntitySprite").limit(5000).run()',
  });
  const response = await fetch(`${WIKI_API}?${params}`, { headers: WIKI_HEADERS });
  if (!response.ok) throw new Error(`Wiki API request failed: ${response.status}`);
  const data = (await response.json()) as SpriteBucketResponse;
  if (data.error) throw new Error(`Wiki sprite query failed: ${data.error}`);

  return { entities: linkEntitySprites(readEntities(), data.bucket ?? []) };
}

function writeEmojis(emojis: { manifest: EmojiManifest; files: Map<string, Uint8Array> }, links: EntityLinks): void {
  fs.rmSync(emojiDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(emojiDir, ENTITY_DIR), { recursive: true });
  for (const [name, png] of emojis.files) {
    fs.writeFileSync(path.join(emojiDir, `${name}.png`), png);
  }
  fs.writeFileSync(path.join(emojiDir, "manifest.json"), JSON.stringify(emojis.manifest));
  fs.writeFileSync(path.join(emojiDir, ENTITY_DIR, "manifest.json"), JSON.stringify(links));
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      version: { type: "string" },
      "cache-dir": { type: "string", default: defaultCacheDir },
      help: { type: "boolean", default: false },
    },
  });

  if (values.help) {
    console.log(HELP);
  } else {
    const cacheDir = path.resolve(root, values["cache-dir"]!);
    // Render emojis and resolve entity links before replacing the folder, so a failed run keeps the previous one.
    const [emojis, links] = await Promise.all([
      renderEmojis({ cacheDir, version: values.version }),
      buildEntityLinks(),
    ]);
    writeEmojis(emojis, links);

    const blocks = Object.keys(emojis.manifest.blocks).length;
    const items = Object.keys(emojis.manifest.items).length;
    const entities = Object.keys(links.entities).length;
    console.log(
      `Emojis for Minecraft ${emojis.manifest.version}: ${blocks.toLocaleString()} blocks · ${items.toLocaleString()} items · ${entities.toLocaleString()} entity links in ${emojiDir}.`,
    );
  }
}
