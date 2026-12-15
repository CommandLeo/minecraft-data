import type { BlockData, EntityData, ItemData } from "minecraft-data-extractor";

export const DATASET_NAMES = ["blocks", "items", "entities"] as const;
export type DatasetName = (typeof DATASET_NAMES)[number];

/** Presentation metadata the extractor library does not provide. */
export interface FieldMeta {
  key: string;
  group: string;
  aliases?: readonly string[];
  description?: string;
  /** Position in the dataset's field table, which decides display order. */
  order?: number;
}

/** Every field needs a description; `""` means no hint yet, so gaps stay greppable. */
type FieldMetaWithoutKey = Omit<FieldMeta, "key"> & { description: string };

interface DatasetMeta {
  title: string;
  singular: string;
}

export const DATASETS = {
  blocks: { title: "Blocks", singular: "block" },
  items: { title: "Items", singular: "item" },
  entities: { title: "Entities", singular: "entity" },
} as const satisfies Record<DatasetName, DatasetMeta>;

export const DATASET_ROUTES: { [D in DatasetName]: `/${D}` } = {
  blocks: "/blocks",
  items: "/items",
  entities: "/entities",
};

export function datasetForPath(pathname: string): DatasetName {
  return DATASET_NAMES.find(name => DATASET_ROUTES[name] === pathname) ?? "blocks";
}

/** Groups, aliases and descriptions per property id; every extractor property must appear here or typecheck fails. */
const BLOCK_FIELDS = {
  name: { group: "Identity", description: "Block display name." },
  id: { group: "Identity", description: "Namespaced block id." },
  destroyTime: {
    group: "Physics",
    aliases: ["hardness", "breakTime"],
    description: "Hardness in seconds; -1 means unbreakable.",
  },
  explosionResistance: { group: "Physics", aliases: ["blastResistance"], description: "Resistance to explosions." },
  friction: {
    group: "Physics",
    aliases: ["slipperiness"],
    description: "Friction coefficient; 0.6 is the vanilla default.",
  },
  speedFactor: {
    group: "Physics",
    aliases: ["speedMultiplier"],
    description: "Movement speed multiplier applied on the block.",
  },
  jumpFactor: {
    group: "Physics",
    aliases: ["jumpMultiplier"],
    description: "Jump velocity multiplier applied on the block.",
  },
  bounceRestitution: {
    group: "Physics",
    aliases: ["bounciness"],
    description: "Fraction of downward velocity kept when bouncing.",
  },
  fallDistanceReduction: {
    group: "Physics",
    aliases: ["fallDamageReduction"],
    description: "Fall distance removed when landing on the block.",
  },
  hasCollision: {
    group: "Physics",
    description:
      "Whether the collision shape is non-empty for the state; a boolean or condition map with the same keys as the collision fields.",
  },
  canOcclude: { group: "Physics", description: "Whether the block occludes adjacent faces." },
  legacySolid: {
    group: "Physics",
    aliases: ["solid"],
    description:
      "Whether the state is solid for movement using vanilla's legacySolid collision-shape calculation; a boolean or condition map.",
  },
  outerCollisionSide: {
    group: "Collision",
    description: "Outermost collision surface distance from the side face, in pixels; null means no collision.",
  },
  outerCollisionTop: {
    group: "Collision",
    description: "Outermost collision surface distance from the top face, in pixels; null means no collision.",
  },
  outerCollisionBottom: {
    group: "Collision",
    description: "Outermost collision surface distance from the bottom face, in pixels; null means no collision.",
  },
  collisionSide: {
    group: "Collision",
    description: "Every collision surface coordinate along the side axis, in pixels; a number or sorted array.",
  },
  collisionTop: {
    group: "Collision",
    description: "Every collision surface coordinate along the vertical axis, in pixels; a number or sorted array.",
  },
  collisionBottom: {
    group: "Collision",
    description: "Every collision surface coordinate below the block, in pixels; a number or sorted array.",
  },
  fullCube: {
    group: "Collision",
    aliases: ["fullBlock"],
    description: "Whether the collision shape is a full block; a boolean or condition map.",
  },
  topFaceFull: {
    group: "Support",
    description:
      "Whether the block support shape fully covers the top boundary face (vanilla SupportType.FULL); a boolean or condition map.",
  },
  bottomFaceFull: {
    group: "Support",
    description:
      "Whether the block support shape fully covers the bottom boundary face (vanilla SupportType.FULL); a boolean or condition map.",
  },
  sideFaceFull: {
    group: "Support",
    description:
      "Whether the block support shape fully covers the north boundary face (vanilla SupportType.FULL); a boolean or condition map. Only the north face is reported, so asymmetric sides such as an open shulker box are not represented here.",
  },
  topFaceCenter: {
    group: "Support",
    description:
      "Whether the top boundary face of the block support shape covers the 2x2 center (vanilla SupportType.CENTER); a boolean or condition map.",
  },
  bottomFaceCenter: {
    group: "Support",
    description:
      "Whether the bottom boundary face of the block support shape covers the 2x2 center (vanilla SupportType.CENTER); a boolean or condition map.",
  },
  topFaceRim: {
    group: "Support",
    description:
      "Whether the top boundary face of the block support shape covers the 2 pixel rim (vanilla SupportType.RIGID); a boolean or condition map.",
  },
  topFaceCollision: {
    group: "Support",
    description: "Whether the collision shape touches the top boundary face; a boolean or condition map.",
  },
  bottomFaceCollision: {
    group: "Support",
    description: "Whether the collision shape touches the bottom boundary face; a boolean or condition map.",
  },
  sideFaceCollision: {
    group: "Support",
    description:
      "Whether the collision shape touches the north boundary face; a boolean or condition map. Only the north face is reported, so asymmetric sides such as an open shulker box are not represented here.",
  },
  pushReaction: {
    group: "Movement",
    description: "Piston push reaction, using the names from the game's PushReaction enum.",
  },
  pushable: {
    group: "Movement",
    aliases: ["moveable", "movable"],
    description: "Whether a piston can push the block; a boolean or condition map.",
  },
  sticky: {
    group: "Movement",
    description: "Whether a sticky piston can pull the block; `partial` for slime and honey blocks.",
  },
  pathfindableLand: {
    group: "Pathfinding",
    description:
      "Whether a land mob's path can pass through the state; a boolean or condition map. This does not mean the block is walkable.",
  },
  pathfindableWater: {
    group: "Pathfinding",
    description: "Whether an aquatic path can pass through the state; a boolean or condition map.",
  },
  pathfindableAir: {
    group: "Pathfinding",
    description: "Whether a flying path can pass through the state; a boolean or condition map.",
  },
  pathType: {
    group: "Pathfinding",
    description:
      "Path node type at the block's own position, such as `open`, `damaging` or `blocked`; a string or condition map. Types that depend on neighbouring blocks are not included.",
  },
  obstructsCactus: {
    group: "Behavior",
    description:
      "Whether the state prevents a cactus from surviving next to it; a boolean or condition map. Lava always obstructs.",
  },
  obstructsTreeGrowth: {
    group: "Behavior",
    description: "Whether the block prevents a sapling from growing into a tree.",
  },
  killsGrass: { group: "Behavior", description: "Whether the block prevents a grass block below it from surviving." },
  liquid: { group: "Behavior", description: "Whether the block is a liquid." },
  replaceable: {
    group: "Behavior",
    description:
      "Whether a different block can replace the state when placed; a boolean or condition map. Same-block stacking and click context are not represented.",
  },
  replaceableByLava: {
    group: "Behavior",
    description:
      "Whether a lava bucket can replace the state; a boolean or condition map. End portals and gateways are never replaceable.",
  },
  randomTicks: {
    group: "Behavior",
    description: "Whether each state is eligible for random ticks; a boolean or condition map.",
  },
  hasBlockEntity: { group: "Behavior", description: "Whether the block has a block entity." },
  hasContainer: {
    group: "Behavior",
    description:
      "Whether the block exposes a container to a hopper below: a WorldlyContainerHolder or a Container block entity.",
  },
  blocksHopperItemPickup: {
    group: "Behavior",
    aliases: ["blocksHopper"],
    description:
      "Whether a hopper directly below cannot pick up item entities above this block; a boolean or condition map.",
  },
  fallingBlock: {
    group: "Behavior",
    aliases: ["gravityBlock", "hasGravity"],
    description: "Whether the block falls as a falling-block entity when unsupported.",
  },
  climbable: { group: "Behavior", description: "Whether the block can be climbed." },
  waterloggable: { group: "Behavior", description: "Whether the block supports waterlogging." },
  washedAwayByFluids: { group: "Behavior", description: "Whether flowing fluids wash the block away." },
  blocksFluidFlow: {
    group: "Behavior",
    description:
      "Whether the state blocks the fluid flow vector; 26.3+ uses the blocks_fluid_flow tag, 26.2 derives it from legacy solid.",
  },
  resetsFallDamage: {
    group: "Behavior",
    aliases: ["fallDamageResetting"],
    description: "Whether landing on the block resets fall damage.",
  },
  dragonImmune: {
    group: "Behavior",
    aliases: ["dragonProof"],
    description: "Whether the ender dragon cannot destroy the block.",
  },
  witherImmune: {
    group: "Behavior",
    aliases: ["witherProof"],
    description: "Whether the wither cannot break the block.",
  },
  spawnable: {
    group: "Spawning",
    aliases: ["isValidSpawn"],
    description: "Whether a mob can spawn on top of the state; a boolean or condition map.",
  },
  spawnableFor: {
    group: "Spawning",
    aliases: ["isValidSpawnEntities"],
    description: "Entity ids a custom spawn rule allows, or `fireImmune`.",
  },
  placementConditions: {
    group: "Placement",
    description:
      "ANDed clauses of ORed neighbour terms; a term names an optional `relation`, a `predicate` such as `solid`, `tag=x` or `light>=8`, and `negated` when it must not hold. `[]` means no restriction, `null` means the source could not be summarized.",
  },
  generatesNaturally: {
    group: "Generation",
    aliases: ["naturalGeneration"],
    description:
      "Whether the block appears in world generation data, structure templates, processor outputs or generation-related class code. This does not mean the block is obtainable in survival.",
  },
  generatesInStructures: {
    group: "Generation",
    aliases: ["structureGeneration"],
    description:
      "Whether the block appears in structure template palettes, jigsaw final states or processor list outputs. Always a subset of generatesNaturally.",
  },
  conductsRedstone: {
    group: "Redstone",
    aliases: ["conductive"],
    description: "Whether the block conducts redstone; a boolean or condition map.",
  },
  redirectsRedstoneDust: {
    group: "Redstone",
    description: "Whether the block redirects redstone dust; true, false or `directional`.",
  },
  emitsRedstonePower: { group: "Redstone", description: "Whether the block can act as a redstone signal source." },
  redstoneReaction: {
    group: "Redstone",
    description: "How the block reacts when a neighbour signal changes: none, shape, full, scheduled or block_entity.",
  },
  comparatorOutput: {
    group: "Redstone",
    description:
      "Values the block can emit to a comparator: a number, a condition map, a numeric set of exact values and [min, max] intervals for runtime values, or null when it never emits.",
  },
  lightEmission: {
    group: "Lighting",
    aliases: ["luminance", "light", "lightLevel"],
    description: "Light level emitted, from 0 to 15; a number or state map.",
  },
  lightDampening: { group: "Lighting", description: "Light dampening, from 0 to 15; a number or state map." },
  blocksSkylight: { group: "Lighting", description: "Whether the block blocks skylight; a boolean or state map." },
  usesShapeForLightOcclusion: {
    group: "Lighting",
    aliases: ["useShapeForLightOcclusion"],
    description: "Whether light occlusion uses the block shape.",
  },
  solidRender: {
    group: "Lighting",
    description:
      "Whether the block occludes as a full block: canOcclude and a full occlusion shape. Also the value that blocks beacon beams; a boolean or condition map.",
  },
  ignitedByLava: { group: "Interaction", description: "Whether lava ignites the block." },
  suffocating: {
    group: "Interaction",
    aliases: ["isSuffocating"],
    description: "Whether the state suffocates entities; a boolean or condition map.",
  },
  requiresCorrectToolForDrops: {
    group: "Interaction",
    aliases: ["needsCorrectTool"],
    description: "Whether the block drops only when mined with the correct tool.",
  },
  hasLootTable: { group: "Interaction", description: "Whether the block has a loot table." },
  soundType: {
    group: "Interaction",
    description: "Sound group used for placing, breaking and walking; a string or condition map.",
  },
  instrument: { group: "Interaction", description: "Note block instrument." },
  mapColor: { group: "Interaction", description: "Map color id; a string or state map." },
  igniteOdds: { group: "Fire", description: "Fire spread odds registered in FireBlock." },
  burnOdds: { group: "Fire", description: "Burn odds registered in FireBlock." },
  contactDamage: {
    group: "Damage",
    description:
      "Damage dealt when an entity touches the block; a number or condition map. 0 when the block does not hurt.",
  },
  contactDamageType: {
    group: "Damage",
    aliases: ["damageType"],
    description:
      "Damage type applied on contact, such as `cactus`, `hot_floor` or `lava`; null when there is no contact damage; a string, null or condition map.",
  },
  xpDrop: {
    group: "Drops",
    description:
      "Experience points dropped when mined; a number or a numeric set of exact values and [min, max] intervals. Default 0.",
  },
  requiresSilkTouch: {
    group: "Drops",
    aliases: ["silkTouchRequired"],
    description: "Whether the block's own item form drops only with a silk touch tool.",
  },
  existsAsItem: { group: "Drops", description: "Whether the block has a direct BlockItem equivalent." },
  fenceAttachable: {
    group: "Connections",
    aliases: ["fenceConnectable", "canAttachToFence"],
    description: "Whether a fence attaches to the state; a boolean or condition map.",
  },
  wallAttachable: {
    group: "Connections",
    aliases: ["wallConnectable", "canAttachToWall"],
    description: "Whether a wall attaches to the state; a boolean or condition map.",
  },
  paneAttachable: {
    group: "Connections",
    aliases: ["paneConnectable", "canAttachToPane"],
    description: "Whether a pane or iron bars attaches to the state; a boolean or condition map.",
  },
  preferredToolType: {
    group: "Tools & tags",
    aliases: ["preferredTool"],
    description: "Tool type preferred for mining the block.",
  },
  requiredToolTier: {
    group: "Tools & tags",
    aliases: ["toolTierRequired"],
    description: "Minimum tool tier required to drop the block.",
  },
  blockTags: { group: "Tools & tags", description: "Block tags the block belongs to." },
} as const satisfies Record<keyof BlockData, FieldMetaWithoutKey>;

const ITEM_FIELDS = {
  name: { group: "Identity", description: "Item display name." },
  id: { group: "Identity", description: "Namespaced item id." },
  stackSize: {
    group: "Basics",
    aliases: ["stackability", "maxStackSize", "maxStackCount"],
    description: "Maximum stack size.",
  },
  rarity: { group: "Basics", description: "Rarity tier: common, uncommon, rare or epic." },
  enchantable: {
    group: "Basics",
    aliases: ["canBeEnchanted"],
    description: "Whether the item can receive enchantments.",
  },
  fireImmune: {
    group: "Basics",
    aliases: ["fireResistant"],
    description: "Whether the item is immune to fire and lava.",
  },
  explosionImmune: {
    group: "Basics",
    aliases: ["blastImmune", "blastResistance"],
    description: "Whether the item survives explosions.",
  },
  survivalObtainable: {
    group: "Obtaining",
    aliases: ["obtainableInSurvival"],
    description: "Whether the item is obtainable in survival mode.",
  },
  craftable: {
    group: "Obtaining",
    aliases: ["canBeCrafted"],
    description: "Whether a crafting recipe produces the item.",
  },
  creativeTabs: { group: "Obtaining", description: "Creative tabs that contain the item." },
  itemTags: { group: "Obtaining", description: "Item tags the item belongs to." },
  brewingIngredient: { group: "Brewing", description: "Whether the item can be used in a brewing stand." },
  brewingFuel: { group: "Brewing", description: "Whether the item fuels a brewing stand." },
  smeltable: {
    group: "Smelting",
    aliases: ["canBeSmelted"],
    description: "Whether a smelting recipe produces the item.",
  },
  cookingTime: { group: "Smelting", aliases: ["smeltingTime"], description: "Smelting time in game ticks." },
  cookingExperience: {
    group: "Smelting",
    aliases: ["smeltingExperience"],
    description: "Experience granted when smelting the item.",
  },
  smokerSmeltable: {
    group: "Smelting",
    aliases: ["smeltableWithSmoker"],
    description: "Whether a smoker recipe produces the item.",
  },
  blastFurnaceSmeltable: {
    group: "Smelting",
    aliases: ["smeltableWithBlastFurnace"],
    description: "Whether a blast furnace recipe produces the item.",
  },
  food: { group: "Food", description: "Whether the item is food." },
  foodNutrition: {
    group: "Food",
    aliases: ["hunger", "foodHunger"],
    description: "Hunger points restored by the item.",
  },
  foodSaturation: { group: "Food", aliases: ["saturation"], description: "Saturation points restored by the item." },
  foodAlwaysEdible: { group: "Food", description: "Whether the item can be eaten at full hunger." },
  villagerFood: { group: "Food", description: "Whether villagers accept the item as food." },
  villagerFoodNutrition: { group: "Food", description: "Nutrition villagers get from the item." },
  compostable: { group: "Food", aliases: ["canBeComposted"], description: "Whether the item can be composted." },
  compostChance: {
    group: "Food",
    aliases: ["composterChance"],
    description: "Chance per compost attempt, from 0 to 1.",
  },
  compostLevelIncrease: {
    group: "Food",
    aliases: ["composterLevelIncrease"],
    description: "Composter levels added by a successful attempt.",
  },
  cookingFuel: { group: "Fuel", description: "Whether the item burns as furnace fuel." },
  cookingBurnTime: { group: "Fuel", description: "Fuel burn time in game ticks." },
  weapon: { group: "Combat", description: "Whether the item has weapon or tool stats." },
  weaponType: { group: "Combat", description: "Tool type such as sword, axe or pickaxe." },
  attackDamage: { group: "Combat", aliases: ["weaponAttackDamage"], description: "Attack damage dealt by the item." },
  attackSpeed: { group: "Combat", aliases: ["weaponAttackSpeed"], description: "Attack speed in attacks per second." },
  armor: { group: "Equipment", description: "Whether the item has armor stats." },
  armorDefense: { group: "Equipment", description: "Armor points granted by the item." },
  armorToughness: { group: "Equipment", description: "Armor toughness granted by the item." },
  armorKnockbackResistance: { group: "Equipment", description: "Knockback resistance fraction granted by the item." },
  equippable: { group: "Equipment", aliases: ["canBeEquipped"], description: "Whether the item can be equipped." },
  equipmentSlot: { group: "Equipment", description: "Slot the item is equipped in." },
  durability: { group: "Equipment", description: "Maximum number of uses before the item breaks." },
  repairItems: {
    group: "Equipment",
    aliases: ["repairable", "canBeRepaired"],
    description: "Item ids or tags that repair the item.",
  },
  useCooldown: { group: "Equipment", aliases: ["cooldown"], description: "Cooldown after using the item." },
  sulfurCubeArchetype: { group: "Special", description: "Sulfur cube archetype selected by the item's tags." },
  jukeboxSong: {
    group: "Special",
    aliases: ["musicDiscSong"],
    description: "Song played when the item is inserted into a jukebox.",
  },
  hidesWaypoint: { group: "Special", description: "Whether the item hides the holder's locator bar waypoint." },
  loweredMobVisibilityTargets: {
    group: "Special",
    description: "Entity ids whose detection of the holder is reduced.",
  },
} as const satisfies Record<keyof ItemData, FieldMetaWithoutKey>;

const ENTITY_FIELDS = {
  name: { group: "Identity", description: "Entity display name." },
  id: { group: "Identity", description: "Namespaced entity id." },
  mobCategory: { group: "Identity", aliases: ["type"], description: "Mob category such as monster, creature or misc." },
  width: { group: "Size", description: "Hitbox width in blocks; a number or condition map." },
  height: { group: "Size", description: "Hitbox height in blocks; a number or condition map." },
  eyeHeight: { group: "Size", aliases: ["eyeLevel"], description: "Eye height in blocks; a number or condition map." },
  maxHealth: {
    group: "Combat",
    aliases: ["health"],
    description:
      "Maximum health; a number, a numeric set of exact values and [min, max] intervals, or a condition map.",
  },
  baseArmor: { group: "Combat", aliases: ["baseProtection", "armor"], description: "Base armor points." },
  baseAttackDamage: {
    group: "Combat",
    aliases: ["baseDamage", "attackDamage"],
    description: "Base attack damage dealt by the entity.",
  },
  baseAttackKnockback: {
    group: "Combat",
    aliases: ["baseKnockback", "attackKnockback"],
    description: "Base attack knockback strength.",
  },
  baseKnockbackResistance: {
    group: "Combat",
    aliases: ["knockbackResistance"],
    description: "Base knockback resistance fraction, from 0 to 1.",
  },
  xpDrop: {
    group: "Drops",
    aliases: ["experienceDrop", "xp"],
    description:
      "Base experience dropped; a number, a numeric set of exact values and [min, max] intervals, or a condition map.",
  },
  stepHeight: { group: "Movement", description: "Maximum height the entity can step up." },
  baseMovementSpeed: {
    group: "Movement",
    aliases: ["movementSpeed"],
    description: "Base movement speed attribute; 0.1 is the player's walking speed.",
  },
  baseFollowRange: {
    group: "Movement",
    aliases: ["followRange"],
    description: "Base follow range in blocks, used for detection and following targets.",
  },
  baseJumpStrength: {
    group: "Movement",
    aliases: ["jumpStrength"],
    description: "Base jump strength attribute; 0.42 is the default jump strength.",
  },
  baseFlyingSpeed: {
    group: "Movement",
    aliases: ["flyingSpeed"],
    description: "Base flying speed attribute.",
  },
  baseSafeFallDistance: {
    group: "Movement",
    aliases: ["safeFallDistance"],
    description: "Base safe fall distance in blocks before fall damage applies.",
  },
  ridesInBoats: {
    group: "Movement",
    aliases: ["canRideBoat", "boatable"],
    description: "Whether the entity can ride in a boat; a boolean or condition map.",
  },
  rideable: {
    group: "Movement",
    aliases: ["canRide"],
    description: "Whether the entity can be ridden; a boolean or condition map.",
  },
  saddleable: {
    group: "Movement",
    aliases: ["canBeSaddled"],
    description: "Whether the entity can be saddled; a boolean or condition map.",
  },
  undead: { group: "Behavior", description: "Whether the entity is in the undead tag." },
  fireImmune: { group: "Behavior", aliases: ["fireResistant"], description: "Whether the entity is immune to fire." },
  living: { group: "Behavior", description: "Whether the entity extends LivingEntity." },
  hurtByWater: { group: "Behavior", description: "Whether the entity takes damage from water." },
  breathesUnderwater: {
    group: "Behavior",
    aliases: ["canBreatheUnderwater"],
    description: "Whether the entity can breathe underwater; a boolean or condition map.",
  },
  opensDoors: { group: "Behavior", aliases: ["canOpenDoors"], description: "Whether the entity can open doors." },
  picksUpItems: {
    group: "Behavior",
    aliases: ["canPickUpItems", "itemPickup"],
    description: "Whether the entity can pick up items.",
  },
  bucketable: {
    group: "Interaction",
    aliases: ["canBeBucketed"],
    description: "Whether the entity can be picked up in a bucket.",
  },
  shearable: {
    group: "Interaction",
    aliases: ["canBeSheared"],
    description: "Whether the entity can be sheared; a boolean or condition map.",
  },
  leashable: {
    group: "Interaction",
    aliases: ["canBeLeashed"],
    description: "Whether the entity can be leashed; a boolean or condition map.",
  },
  hasContainer: { group: "Interaction", description: "Whether the entity type implements Container." },
  summonable: {
    group: "Spawning",
    aliases: ["canBeSummoned"],
    description: "Whether the entity type can be summoned.",
  },
  savedOnReload: {
    group: "Spawning",
    aliases: ["persistent"],
    description: "Whether the entity is saved when the world reloads.",
  },
  hazardImmunities: {
    group: "Spawning",
    aliases: ["spawnsInsideHazards"],
    description: "Block ids the entity can spawn inside.",
  },
} as const satisfies Record<keyof EntityData, FieldMetaWithoutKey>;

const DATASET_FIELDS = {
  blocks: BLOCK_FIELDS,
  items: ITEM_FIELDS,
  entities: ENTITY_FIELDS,
};

export type DatasetFieldKey<D extends DatasetName> = keyof (typeof DATASET_FIELDS)[D] & string;

/** Visible columns at first load, in display order. */
export const DEFAULT_COLUMNS: { [D in DatasetName]: readonly DatasetFieldKey<D>[] } = {
  blocks: [
    "name",
    "destroyTime",
    "explosionResistance",
    "legacySolid",
    "outerCollisionSide",
    "outerCollisionTop",
    "pushable",
    "conductsRedstone",
  ],
  items: [
    "name",
    "stackSize",
    "survivalObtainable",
    "rarity",
    "craftable",
    "food",
    "weapon",
    "armor",
    "durability",
    "cookingBurnTime",
    "sulfurCubeArchetype",
  ],
  entities: ["name", "mobCategory", "width", "height", "maxHealth"],
};

function fieldMetaMap(fields: Record<string, FieldMetaWithoutKey>): Map<string, FieldMeta> {
  const map = new Map<string, FieldMeta>();
  for (const [key, meta] of Object.entries(fields)) map.set(key, { key, ...meta, order: map.size });
  return map;
}

const META_BY_DATASET: Record<DatasetName, Map<string, FieldMeta>> = {
  blocks: fieldMetaMap(BLOCK_FIELDS),
  items: fieldMetaMap(ITEM_FIELDS),
  entities: fieldMetaMap(ENTITY_FIELDS),
};

export function getFieldMeta(dataset: DatasetName, key: string): FieldMeta {
  const meta = META_BY_DATASET[dataset].get(key);
  if (meta) return meta;
  return { key, group: "Other" };
}

export function fallbackLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\bId\b/g, "ID")
    .replace(/^./, character => character.toUpperCase());
}
