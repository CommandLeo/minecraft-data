/** Which emoji set a decoration draws from. */
type ValueIconSet = "blocks" | "items";

interface ValueIcon {
  set: ValueIconSet;
  id: string;
}

const item = (id: string): ValueIcon => ({ set: "items", id });

/** Tool types use iron so the icon names the type; tiers use the tier's material. */
const VALUE_ICONS: Record<string, Record<string, ValueIcon>> = {
  preferredToolType: {
    axe: item("iron_axe"),
    hoe: item("iron_hoe"),
    pickaxe: item("iron_pickaxe"),
    shovel: item("iron_shovel"),
  },
  requiredToolTier: {
    wood: item("oak_planks"),
    wooden: item("oak_planks"),
    stone: item("stone"),
    copper: item("copper_ingot"),
    iron: item("iron_ingot"),
    gold: item("gold_ingot"),
    golden: item("gold_ingot"),
    diamond: item("diamond"),
    netherite: item("netherite_ingot"),
  },
  weaponType: {
    sword: item("iron_sword"),
    axe: item("iron_axe"),
    pickaxe: item("iron_pickaxe"),
    shovel: item("iron_shovel"),
    hoe: item("iron_hoe"),
    spear: item("iron_spear"),
    trident: item("trident"),
    mace: item("mace"),
  },
};

/** Arrays whose entries are already ids in an emoji set. */
const ARRAY_ICON_SETS: Record<string, ValueIconSet> = {
  repairItems: "items",
  hazardImmunities: "blocks",
};

export function valueIcon(fieldKey: string, value: string): ValueIcon | undefined {
  return VALUE_ICONS[fieldKey]?.[value.toLowerCase()];
}

export function arrayIconSet(fieldKey: string): ValueIconSet | undefined {
  return ARRAY_ICON_SETS[fieldKey];
}
