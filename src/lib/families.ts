import { getCollator } from "#i18n/core.ts";
import type { Dataset, FamilyMember, Row } from "#lib/data-types.ts";

// Wood variants keep the game's material order instead of alphabetical order.
const WOOD_ORDER = [
  "oak",
  "spruce",
  "birch",
  "jungle",
  "acacia",
  "dark oak",
  "mangrove",
  "pale oak",
  "poplar",
  "cherry",
  "crimson",
  "warped",
];

const WOOD_MATCHERS = WOOD_ORDER.map((wood, rank) => ({ match: ` ${wood} `, rank })).toSorted(
  (left, right) => right.match.length - left.match.length,
);

// Copper families order by oxidation state, with unoxidized variants first.
const COPPER_STATE_ORDER = ["exposed", "weathered", "oxidized"];
const COPPER_MATCHERS = COPPER_STATE_ORDER.map((state, rank) => ({ match: ` ${state} `, rank }));
const COPPER_FAMILIES = new Set([
  "copper",
  "bulb",
  "copper golem statue",
  "copper chain",
  "copper bars",
  "copper chest",
  "copper lantern",
  "copper grate",
  "lightning rod",
]);

// Corals follow the game's block registration order, with dead variants last.
const CORAL_ORDER = ["tube", "brain", "bubble", "fire", "horn"];
const CORAL_MATCHERS = CORAL_ORDER.map((coral, rank) => ({ match: ` ${coral} `, rank }));
const CORAL_FAMILIES = new Set(["coral", "coral block", "coral fan"]);

// Families whose members are grouped and ordered by material.
const MATERIAL_FAMILIES = new Set(["stairs", "slab", "wall", "door", "trapdoor"]);

// Only recognized block forms become families; unrelated names that share a word stay individual.
const FAMILY_FORMS = {
  "stained glass pane": "Stained Glass Panes",
  "glazed terracotta": "Glazed Terracotta",
  "concrete powder": "Concrete Powder",
  "stained glass": "Stained Glass",
  stairs: "Stairs",
  slab: "Slabs",
  wall: "Walls",
  fence: "Fences",
  gate: "Fence Gates",
  door: "Doors",
  trapdoor: "Trapdoors",
  button: "Buttons",
  plate: "Pressure Plates",
  "hanging sign": "Hanging Signs",
  sign: "Signs",
  planks: "Planks",
  log: "Logs",
  wood: "Wood",
  leaves: "Leaves",
  sapling: "Saplings",
  wool: "Wool",
  carpet: "Carpets",
  concrete: "Concrete",
  terracotta: "Terracotta",
  bed: "Beds",
  banner: "Banners",
  candle: "Candles",
  box: "Shulker Boxes",
  shelf: "Shelves",
  copper: "Copper",
  bulb: "Copper Bulbs",
  "copper golem statue": "Copper Golem Statues",
  "copper chain": "Copper Chains",
  "copper bars": "Copper Bars",
  "copper chest": "Copper Chests",
  "copper lantern": "Copper Lanterns",
  "copper grate": "Copper Grates",
  "lightning rod": "Lightning Rods",
} as const satisfies Record<string, string>;

const FAMILY_SUFFIXES = (Object.keys(FAMILY_FORMS) as (keyof typeof FAMILY_FORMS)[]).toSorted(
  (left, right) => right.length - left.length,
);

// Vanilla tags that already list exactly the family's blocks. These win over the
// name heuristics, which stay as the fallback for forms without a matching tag.
const FAMILY_TAGS = {
  buttons: { key: "button", label: "Buttons" },
  doors: { key: "door", label: "Doors" },
  fences: { key: "fence", label: "Fences" },
  fence_gates: { key: "gate", label: "Fence Gates" },
  all_hanging_signs: { key: "hanging sign", label: "Hanging Signs" },
  leaves: { key: "leaves", label: "Leaves" },
  planks: { key: "planks", label: "Planks" },
  pressure_plates: { key: "plate", label: "Pressure Plates" },
  wooden_shelves: { key: "shelf", label: "Shelves" },
  signs: { key: "sign", label: "Signs" },
  slabs: { key: "slab", label: "Slabs" },
  stairs: { key: "stairs", label: "Stairs" },
  trapdoors: { key: "trapdoor", label: "Trapdoors" },
  walls: { key: "wall", label: "Walls" },
  banners: { key: "banner", label: "Banners" },
  beds: { key: "bed", label: "Beds" },
  candles: { key: "candle", label: "Candles" },
  candle_cakes: { key: "cake with candle", label: "Cakes with Candles" },
  wool_carpets: { key: "carpet", label: "Carpets" },
  concrete: { key: "concrete", label: "Concrete" },
  concrete_powders: { key: "concrete powder", label: "Concrete Powder" },
  glazed_terracotta: { key: "glazed terracotta", label: "Glazed Terracotta" },
  shulker_boxes: { key: "box", label: "Shulker Boxes" },
  terracotta: { key: "terracotta", label: "Terracotta" },
  wool: { key: "wool", label: "Wool" },
  copper_golem_statues: { key: "copper golem statue", label: "Copper Golem Statues" },
  flower_pots: { key: "flower pot", label: "Flower Pot" },
} as const satisfies Record<string, { key: string; label: string }>;

const FAMILY_EXCLUSIONS: Partial<Record<keyof typeof FAMILY_FORMS, (name: string) => boolean>> = {
  bed: name => name === "straw bed",
  carpet: name => name === "moss carpet" || name === "pale moss carpet",
  copper: name => name.includes("raw"),
};

// The flowers block tag also covers leaves and other plants, which stay out of the family.
const FLOWER_TAG = "flowers";
const NON_FLOWER_IDS = new Set([
  "cherry_leaves",
  "chorus_flower",
  "flowering_azalea",
  "flowering_azalea_leaves",
  "mangrove_propagule",
  "pink_petals",
  "spore_blossom",
]);

// Small matches stay individual rows even when the form is recognized.
const MIN_FAMILY_MEMBERS = 8;
// Entity forms are explicit, so even the small minecart family merges.
const MIN_ENTITY_FAMILY_MEMBERS = 2;

type FamilyMatcher = (row: Row) => { key: string; label: string } | null;

interface FamilyGroup {
  key: string;
  label: string;
  rows: Row[];
}

/** Builds a single family member's row from the family aggregates for query and filter matching. */
export function familyMemberRow(row: Row, member: FamilyMember): Row {
  const memberRow: Row = { id: member.id, name: member.name };
  const variantFields = new Set(row.family?.variantFields ?? []);

  for (const [key, value] of Object.entries(row)) {
    if (key === "id" || key === "name" || key === "rowKey" || key === "family") continue;
    if (variantFields.has(key) && value !== null && typeof value === "object" && !Array.isArray(value)) {
      memberRow[key] = (value as Record<string, unknown>)[member.name];
    } else {
      memberRow[key] = value;
    }
  }
  return memberRow;
}

/**
 * A member row as the grouped table displays it: the family label is its name.
 * The member id and values stay, so id and conditional queries still work.
 */
export function familyQueryRow(row: Row, member: FamilyMember, flat?: Row): Row {
  const memberRow = flat ?? familyMemberRow(row, member);
  return memberRow.name === row.name ? memberRow : { ...memberRow, name: row.name };
}

/** Merges rows that share a recognized family form into one family row. */
export function groupDataset(dataset: Dataset): Dataset {
  const familyFor = dataset.name === "blocks" ? blockFamilyFor : dataset.name === "entities" ? entityFamilyFor : null;
  if (!familyFor) return dataset;
  const minMembers = dataset.name === "blocks" ? MIN_FAMILY_MEMBERS : MIN_ENTITY_FAMILY_MEMBERS;
  return { ...dataset, rows: groupRows(dataset.rows, familyFor, minMembers), facets: new Map() };
}

function groupRows(rows: Row[], familyFor: FamilyMatcher, minMembers: number): Row[] {
  const groups = new Map<string, FamilyGroup>();
  const groupByRow = new Map<Row, FamilyGroup>();

  for (const row of rows) {
    const family = familyFor(row);
    if (!family) continue;
    const key = family.key;
    let group = groups.get(key);
    if (!group) {
      group = { key, label: family.label, rows: [] };
      groups.set(key, group);
    }
    group.rows.push(row);
    groupByRow.set(row, group);
  }

  const result: Row[] = [];
  const emitted = new Set<string>();
  for (const row of rows) {
    const group = groupByRow.get(row);
    if (!group || group.rows.length < minMembers) {
      result.push(row);
      continue;
    }
    if (emitted.has(group.key)) continue;
    emitted.add(group.key);
    result.push(buildFamilyRow(group));
  }
  return result;
}

function buildFamilyRow(group: FamilyGroup): Row {
  const compare = MATERIAL_FAMILIES.has(group.key)
    ? compareMaterialMembers
    : COPPER_FAMILIES.has(group.key)
      ? compareCopperMembers
      : CORAL_FAMILIES.has(group.key)
        ? compareCoralMembers
        : group.key === "head"
          ? compareHeadMembers
          : group.key === "banner" || group.key === "hanging sign" || group.key === "sign"
            ? compareWallMembers
            : compareFamilyMembers;
  const members = group.rows.toSorted(compare);
  return rebuildFamilyRow(
    {
      id: [],
      rowKey: `family:${group.key}`,
      name: group.label,
      family: { label: group.label, members: [], variantFields: [] },
    },
    members,
  );
}

/** Rebuilds a family row from the members that survived a query or filter. */
export function rebuildFamilyRow(template: Row, members: Row[]): Row {
  const familyMembers: FamilyMember[] = members.map(row => ({
    id: String(row.id),
    name: String(row.name),
  }));

  const row: Row = {
    id: familyMembers.map(member => member.id),
    rowKey: template.rowKey,
    name: template.name,
  };
  const variantFields: string[] = [];

  const keys = new Set<string>();
  for (const member of members) {
    for (const key of Object.keys(member)) keys.add(key);
  }
  keys.delete("id");
  keys.delete("name");
  keys.delete("rowKey");
  keys.delete("family");

  for (const key of keys) {
    const result = aggregateField(members, key);
    if (result.value === undefined) continue;
    row[key] = result.value;
    if (result.varied) variantFields.push(key);
  }

  row.family = {
    label: template.family?.label ?? String(template.name ?? ""),
    members: familyMembers,
    variantFields,
    ...(familyMembers.length < (template.family?.members.length ?? 0) ? { filtered: true } : {}),
  };
  return row;
}

function compareFamilyMembers(left: Row, right: Row): number {
  const leftName = String(left.name);
  const rightName = String(right.name);
  return woodRank(leftName) - woodRank(rightName) || getCollator().compare(leftName, rightName);
}

// Stairs, slabs, doors and trapdoors keep each material together in a single family row.
function compareMaterialMembers(left: Row, right: Row): number {
  const leftName = String(left.name);
  const rightName = String(right.name);
  const leftRank = materialRank(left);
  const rightRank = materialRank(right);
  return (
    leftRank - rightRank ||
    (leftRank === 0 ? woodRank(leftName) - woodRank(rightName) : 0) ||
    (leftRank === 1 ? compareCopperMembers(left, right) : 0) ||
    getCollator().compare(leftName, rightName)
  );
}

// Family order: wood, copper, wool, concrete, iron, stone, hard stone, deepslate, everything else.
function materialRank(row: Row): number {
  const name = String(row.name);
  const padded = ` ${name.toLowerCase()} `;
  // Petrified oak names a wood but is stone, so it falls through to the value checks.
  if (!padded.includes(" petrified ") && (woodRank(name) < WOOD_ORDER.length || padded.includes(" bamboo "))) return 0;
  if (padded.includes(" copper ")) return 1;
  if (padded.includes(" wool ")) return 2;
  if (padded.includes(" concrete ")) return 3;
  if (padded.includes(" iron ")) return 4;
  // Stone-based blocks share destroy time 1.5 and blast resistance 6.
  if (row.destroyTime === 1.5 && row.explosionResistance === 6) return 5;
  if (row.destroyTime === 2 && row.explosionResistance === 6) return 6;
  if (padded.includes(" deepslate ")) return 7;
  return 8;
}

// Player heads lead each group and piglin heads close it, so the player's own head is easy to find.
function compareHeadMembers(left: Row, right: Row): number {
  const leftName = String(left.name).toLowerCase();
  const rightName = String(right.name).toLowerCase();
  return (
    Number(leftName.includes(" wall ")) - Number(rightName.includes(" wall ")) ||
    Number(rightName.startsWith("player ")) - Number(leftName.startsWith("player ")) ||
    Number(leftName.startsWith("piglin ")) - Number(rightName.startsWith("piglin ")) ||
    compareFamilyMembers(left, right)
  );
}

// Standard blocks come before the wall-mounted variants.
function compareWallMembers(left: Row, right: Row): number {
  const leftWall = Number(String(left.name).toLowerCase().includes(" wall "));
  const rightWall = Number(String(right.name).toLowerCase().includes(" wall "));
  return leftWall - rightWall || compareFamilyMembers(left, right);
}

function compareCopperMembers(left: Row, right: Row): number {
  const leftName = String(left.name);
  const rightName = String(right.name);
  return (
    copperRank(leftName) - copperRank(rightName) ||
    Number(leftName.toLowerCase().startsWith("waxed ")) - Number(rightName.toLowerCase().startsWith("waxed ")) ||
    getCollator().compare(leftName, rightName)
  );
}

function copperRank(name: string): number {
  const padded = ` ${name.toLowerCase()} `;
  return COPPER_MATCHERS.find(candidate => padded.includes(candidate.match))?.rank ?? -1;
}

function compareCoralMembers(left: Row, right: Row): number {
  const leftName = String(left.name);
  const rightName = String(right.name);
  return (
    Number(leftName.toLowerCase().startsWith("dead ")) - Number(rightName.toLowerCase().startsWith("dead ")) ||
    Number(leftName.toLowerCase().includes(" wall ")) - Number(rightName.toLowerCase().includes(" wall ")) ||
    coralRank(leftName) - coralRank(rightName) ||
    getCollator().compare(leftName, rightName)
  );
}

function coralRank(name: string): number {
  const padded = ` ${name.toLowerCase()} `;
  return CORAL_MATCHERS.find(candidate => padded.includes(candidate.match))?.rank ?? CORAL_ORDER.length;
}

// Matches the wood name anywhere so stripped variants and colored poplar leaves stay with their wood.
function woodRank(name: string): number {
  const padded = ` ${name.toLowerCase()} `;
  return WOOD_MATCHERS.find(candidate => padded.includes(candidate.match))?.rank ?? WOOD_ORDER.length;
}

// When members disagree, each keeps its full name as a condition; the subtable merges equal values.
function aggregateField(members: Row[], key: string): { value: unknown; varied: boolean } {
  const first = members[0]?.[key];
  const firstKey = valueKey(first);
  if (members.every(member => valueKey(member[key]) === firstKey)) return { value: first, varied: false };

  const conditional: Record<string, unknown> = {};
  for (const member of members) {
    conditional[String(member.name ?? "")] = member[key];
  }
  return { value: conditional, varied: true };
}

function valueKey(value: unknown): string {
  return value === undefined ? "\u0000missing" : JSON.stringify(value);
}

function blockFamilyFor(row: Row): { key: string; label: string } | null {
  const lower = String(row.name ?? "").toLowerCase();
  const tags = Array.isArray(row.blockTags) ? row.blockTags : [];

  for (const tag of tags) {
    if (typeof tag !== "string") continue;
    const family = (FAMILY_TAGS as Record<string, { key: string; label: string }>)[tag];
    if (family) return family;
  }

  // Fallbacks for versions whose tags do not carry these forms yet.
  if (lower === "flower pot" || lower.startsWith("potted ")) {
    return { key: "flower pot", label: "Flower Pot" };
  }

  if (Array.isArray(row.blockTags) && row.blockTags.includes(FLOWER_TAG) && !NON_FLOWER_IDS.has(String(row.id))) {
    return { key: "flower", label: "Flowers" };
  }

  if (lower.startsWith("cake with ") && lower.endsWith(" candle")) {
    return { key: "cake with candle", label: "Cakes with Candles" };
  }
  if (/(?:^| )coral (?:wall )?fan$/.test(lower)) return { key: "coral fan", label: "Coral Fans" };
  if (/(?:^| )coral block$/.test(lower)) return { key: "coral block", label: "Coral Blocks" };
  if (/(?:^| )coral$/.test(lower)) return { key: "coral", label: "Corals" };

  // Heads and skulls share one family; the piston head is machinery, not a head.
  if (lower === "piston head") return null;
  if (lower.endsWith(" head") || lower.endsWith(" skull")) return { key: "head", label: "Heads" };

  // The logs tag keys membership; the name only picks the form, since vanilla has
  // no stripped or log-vs-wood tags. This also keeps melon and dripleaf stems out.
  if (Array.isArray(row.blockTags) && row.blockTags.includes("logs")) {
    const stripped = lower.startsWith("stripped ");
    if (lower.endsWith(" log") || lower.endsWith(" stem")) {
      return stripped ? { key: "stripped log", label: "Stripped Logs" } : { key: "log", label: "Logs" };
    }
    if (lower.endsWith(" wood") || lower.endsWith(" hyphae")) {
      return stripped ? { key: "stripped wood", label: "Stripped Wood" } : { key: "wood", label: "Wood" };
    }
  }

  for (const suffix of FAMILY_SUFFIXES) {
    if (lower === suffix || lower.endsWith(` ${suffix}`)) {
      const match = { key: suffix, label: FAMILY_FORMS[suffix] };
      return FAMILY_EXCLUSIONS[match.key]?.(lower) ? null : match;
    }
  }
  return null;
}

function entityFamilyFor(row: Row): { key: string; label: string } | null {
  const lower = String(row.name ?? "").toLowerCase();

  if (/(?:^| )minecart(?: |$)/.test(lower)) {
    return { key: "minecart", label: "Minecarts" };
  }

  // The bamboo raft carries chests but is not named a boat.
  if (lower.endsWith(" boat with chest") || lower.endsWith(" raft with chest")) {
    return { key: "chest boat", label: "Chest Boats" };
  }

  if (lower.endsWith(" boat") || lower.endsWith(" raft")) {
    return { key: "boat", label: "Boats" };
  }

  return null;
}
