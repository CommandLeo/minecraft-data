import { expect, test } from "vitest";

import type { Dataset, Row } from "#lib/data-types.ts";
import { familyMemberRow, groupDataset, rebuildFamilyRow } from "#lib/families.ts";
import { matchesText } from "#lib/query/evaluate.ts";

function testDataset(name: Dataset["name"], rows: Row[]): Dataset {
  return {
    name,
    version: "test",
    rows,
    fields: [],
    facets: new Map(),
    mapColors: {},
    emojis: {},
    tagBlocks: new Map(),
  };
}

const groupBlockRows = (rows: Row[]): Row[] => groupDataset(testDataset("blocks", rows)).rows;
const groupEntityRows = (rows: Row[]): Row[] => groupDataset(testDataset("entities", rows)).rows;

const woodNames = ["Acacia", "Birch", "Cherry", "Dark Oak", "Jungle", "Mangrove", "Oak", "Spruce"];
const colorNames = ["White", "Orange", "Magenta", "Yellow", "Lime", "Pink", "Gray", "Black"];

const baseRows: Row[] = [
  ...woodNames.map(name => ({
    id: `${name.toLowerCase().replaceAll(" ", "_")}_stairs`,
    name: `${name} Stairs`,
    destroyTime: 2,
    explosionResistance: 3,
    friction: 0.6,
    blockTags: ["a"],
  })),
  {
    id: "stone_stairs",
    name: "Stone Stairs",
    destroyTime: 1.5,
    explosionResistance: 6,
    friction: 0.6,
    blockTags: ["a", "c"],
  },
  { id: "stone", name: "Stone", destroyTime: 1.5, explosionResistance: 6, friction: 0.6 },
];

test("groups rows by their trailing family word", () => {
  const grouped = groupBlockRows(baseRows);
  const stairs = grouped.find(row => row.rowKey === "family:stairs");

  expect(grouped.length).toBe(2);
  if (!stairs) expect.unreachable();
  expect(stairs.name).toBe("Stairs");
  expect(stairs.id).toEqual([
    "oak_stairs",
    "spruce_stairs",
    "birch_stairs",
    "jungle_stairs",
    "acacia_stairs",
    "dark_oak_stairs",
    "mangrove_stairs",
    "cherry_stairs",
    "stone_stairs",
  ]);
  expect(stairs.family?.members.length).toBe(9);
  expect(stairs.family?.members[0]?.name).toBe("Oak Stairs");
  expect(grouped[1]?.name).toBe("Stone");
});

test("uses an exact family tag before the name suffix", () => {
  const rows: Row[] = Array.from({ length: 8 }, (_, index) => ({
    id: `thing_${index}`,
    name: `Thing ${index}`,
    blockTags: ["stairs"],
  }));

  const grouped = groupBlockRows(rows);
  expect(grouped).toHaveLength(1);
  expect(grouped[0]?.name).toBe("Stairs");
  expect(grouped[0]?.family?.members).toHaveLength(8);
});

test("separates stripped logs and stripped wood from the plain forms", () => {
  const woods = ["Oak", "Spruce", "Birch", "Jungle", "Acacia", "Dark Oak", "Mangrove", "Cherry"];
  const named = [
    ...woods.flatMap((wood, index) =>
      [`${wood} Log`, `${wood} Wood`, `Stripped ${wood} Log`, `Stripped ${wood} Wood`].map(name => ({
        id: `${name.toLowerCase().replaceAll(" ", "_")}_${index}`,
        name,
      })),
    ),
    ...[
      "Crimson Stem",
      "Warped Stem",
      "Crimson Hyphae",
      "Warped Hyphae",
      "Stripped Crimson Stem",
      "Stripped Warped Stem",
      "Stripped Crimson Hyphae",
      "Stripped Warped Hyphae",
    ].map(name => ({ id: `${name.toLowerCase().replaceAll(" ", "_")}`, name })),
  ].map(row => ({ id: row.id, name: row.name, blockTags: ["logs"] }));

  const grouped = groupBlockRows([...named, { id: "big_dripleaf_stem", name: "Big Dripleaf Stem" }]);
  const keys = grouped
    .map(row => row.rowKey)
    .filter(Boolean)
    .toSorted();
  expect(keys).toEqual(["family:log", "family:stripped log", "family:stripped wood", "family:wood"]);
  expect(grouped.find(row => row.rowKey === "family:log")?.family?.members).toHaveLength(10);
  expect(grouped.find(row => row.rowKey === "family:stripped log")?.family?.members).toHaveLength(10);
  expect(grouped.find(row => row.rowKey === "family:wood")?.family?.members).toHaveLength(10);
  expect(grouped.find(row => row.rowKey === "family:stripped wood")?.family?.members).toHaveLength(10);
  expect(grouped.find(row => row.name === "Big Dripleaf Stem")?.family).toBeUndefined();
});

test("orders wood variants by wood type", () => {
  const woods = [
    "Warped",
    "Crimson",
    "Poplar",
    "Pale Oak",
    "Cherry",
    "Mangrove",
    "Dark Oak",
    "Acacia",
    "Jungle",
    "Birch",
    "Spruce",
    "Oak",
  ];
  const rows: Row[] = woods.map((wood, index) => ({ id: `planks_${index}`, name: `${wood} Planks` }));

  const planks = groupBlockRows(rows).find(row => row.rowKey === "family:planks");
  expect(planks?.family?.members.map(member => member.name)).toEqual(
    [
      "Oak",
      "Spruce",
      "Birch",
      "Jungle",
      "Acacia",
      "Dark Oak",
      "Mangrove",
      "Pale Oak",
      "Poplar",
      "Cherry",
      "Crimson",
      "Warped",
    ].map(wood => `${wood} Planks`),
  );

  const leaves: Row[] = [
    ...["Oak", "Spruce", "Birch", "Jungle", "Acacia", "Dark Oak", "Mangrove", "Pale Oak"].map((wood, index) => ({
      id: `leaves_${index}`,
      name: `${wood} Leaves`,
    })),
    ...["Orange", "Red", "Yellow"].map((color, index) => ({
      id: `poplar_leaves_${index}`,
      name: `${color} Poplar Leaves`,
    })),
  ];

  const leafFamily = groupBlockRows(leaves).find(row => row.rowKey === "family:leaves");
  expect(leafFamily?.family?.members.slice(-3).map(member => member.name)).toEqual([
    "Orange Poplar Leaves",
    "Red Poplar Leaves",
    "Yellow Poplar Leaves",
  ]);
});

test("builds a member row from family aggregates", () => {
  const familyRow: Row = {
    id: ["a_stairs", "b_stairs"],
    rowKey: "family:stairs",
    name: "Stairs",
    family: {
      label: "Stairs",
      members: [
        { id: "a_stairs", name: "A Stairs" },
        { id: "b_stairs", name: "B Stairs" },
      ],
      variantFields: ["mapColor", "destroyTime"],
    },
    mapColor: { "A Stairs": { "waterlogged=true": "water" }, "B Stairs": "stone" },
    destroyTime: { "A Stairs": 1, "B Stairs": 2 },
    friction: 0.6,
  };

  expect(familyMemberRow(familyRow, familyRow.family!.members[0]!)).toEqual({
    id: "a_stairs",
    name: "A Stairs",
    mapColor: { "waterlogged=true": "water" },
    destroyTime: 1,
    friction: 0.6,
  });
});

test("keeps shared values and keys differing ones by full member name", () => {
  const stairs = groupBlockRows(baseRows).find(row => row.rowKey === "family:stairs");
  if (!stairs) expect.unreachable();

  expect(stairs.friction).toBe(0.6);
  expect(stairs.family?.variantFields?.includes("destroyTime")).toBeTruthy();
  expect(stairs.family?.variantFields?.includes("blockTags")).toBeTruthy();
  expect(!stairs.family?.variantFields?.includes("friction")).toBeTruthy();

  expect(stairs.destroyTime).toEqual(
    Object.fromEntries([...woodNames.map(name => [`${name} Stairs`, 2]), ["Stone Stairs", 1.5]]),
  );
  expect(stairs.blockTags).toEqual(
    Object.fromEntries([...woodNames.map(name => [`${name} Stairs`, ["a"]]), ["Stone Stairs", ["a", "c"]]]),
  );
});

test("rebuilds a family from the members that survived a query", () => {
  const familyRow: Row = {
    id: ["a_stairs", "b_stairs"],
    rowKey: "family:stairs",
    name: "Stairs",
    family: {
      label: "Stairs",
      members: [
        { id: "a_stairs", name: "A Stairs" },
        { id: "b_stairs", name: "B Stairs" },
      ],
      variantFields: ["destroyTime"],
    },
    destroyTime: { "A Stairs": 2, "B Stairs": 1.5 },
    friction: 0.6,
  };

  const rebuilt = rebuildFamilyRow(familyRow, [{ id: "b_stairs", name: "B Stairs", destroyTime: 1.5, friction: 0.6 }]);

  expect(rebuilt.id).toEqual(["b_stairs"]);
  expect(rebuilt.family?.members).toEqual([{ id: "b_stairs", name: "B Stairs" }]);
  expect(rebuilt.family?.variantFields).toEqual([]);
  expect(rebuilt.family?.filtered).toBe(true);
  expect(rebuilt.destroyTime).toBe(1.5);
  expect(rebuilt.friction).toBe(0.6);
});

test("groups every decorative flower into one family", () => {
  const names = [
    "Allium",
    "Azure Bluet",
    "Blue Orchid",
    "Cactus Flower",
    "Closed Eyeblossom",
    "Cornflower",
    "Dandelion",
    "Golden Dandelion",
    "Lilac",
    "Lily of the Valley",
    "Open Eyeblossom",
    "Orange Tulip",
    "Oxeye Daisy",
    "Peony",
    "Pink Tulip",
    "Pitcher Plant",
    "Poppy",
    "Red Tulip",
    "Rose Bush",
    "Sunflower",
    "Torchflower",
    "White Tulip",
    "Wildflowers",
    "Wither Rose",
  ];
  const rows: Row[] = [
    ...names.map(name => ({
      id: `${name.toLowerCase().replaceAll(" ", "_")}`,
      name,
      blockTags: ["flowers"],
    })),
    { id: "chorus_flower", name: "Chorus Flower", blockTags: ["flowers"] },
    { id: "potted_poppy", name: "Potted Poppy", blockTags: ["flower_pots"] },
  ];

  const grouped = groupBlockRows(rows);
  const flowers = grouped.find(row => row.rowKey === "family:flower");

  expect(flowers?.name).toBe("Flowers");
  expect(flowers?.family?.members.length).toBe(names.length);
  expect(grouped.some(row => row.name === "Chorus Flower")).toBeTruthy();
  expect(grouped.some(row => row.name === "Potted Poppy")).toBeTruthy();
});

test("matches flowers by id so localized names still group", () => {
  const flowers = [
    ["poppy", "Mohn"],
    ["dandelion", "Löwenzahn"],
    ["allium", "Sternlauch"],
    ["azure_bluet", "Porzellansternchen"],
    ["cornflower", "Kornblume"],
    ["oxeye_daisy", "Margerite"],
    ["lilac", "Flieder"],
    ["peony", "Pfingstrose"],
  ];
  const rows: Row[] = flowers.map(([id, name]) => ({
    id: `${id}`,
    name,
    blockTags: ["flowers"],
  }));

  const grouped = groupBlockRows(rows);
  expect(grouped.length).toBe(1);
  expect(grouped[0]?.family?.members.length).toBe(flowers.length);
});

test("keeps non-flower blocks in the flowers tag out of the family", () => {
  const ids = [
    "cherry_leaves",
    "chorus_flower",
    "flowering_azalea",
    "flowering_azalea_leaves",
    "mangrove_propagule",
    "pink_petals",
    "spore_blossom",
  ];
  const rows: Row[] = ids.map((id, index) => ({
    id: `${id}`,
    name: `Block ${index}`,
    blockTags: ["flowers"],
  }));

  const grouped = groupBlockRows(rows);
  expect(grouped.length).toBe(rows.length);
  expect(grouped.every(row => !row.family)).toBeTruthy();
});

test("micro families stay as individual rows", () => {
  const grouped = groupBlockRows([
    { id: "allium", name: "Allium" },
    { id: "potted_allium", name: "Potted Allium" },
  ]);

  expect(grouped.length).toBe(2);
  expect(grouped.every(row => !row.family)).toBeTruthy();
});

test("unrecognized shared suffixes stay individual", () => {
  const names = [
    "Bone Block",
    "Coal Block",
    "Dirt Block",
    "Glass Block",
    "Gold Block",
    "Ice Block",
    "Sand Block",
    "Snow Block",
  ];
  const rows: Row[] = names.map((name, index) => ({ id: `block_${index}`, name }));

  const grouped = groupBlockRows(rows);
  expect(grouped.length).toBe(rows.length);
  expect(grouped.every(row => !row.family)).toBeTruthy();
});

test("recognized families below the size cutoff stay individual", () => {
  const rows: Row[] = ["White", "Orange", "Magenta", "Yellow", "Lime", "Pink", "Gray"].map(name => ({
    id: `${name.toLowerCase()}_slab`,
    name: `${name} Slab`,
  }));

  const grouped = groupBlockRows(rows);
  expect(grouped.length).toBe(rows.length);
  expect(grouped.every(row => !row.family)).toBeTruthy();
});

test("multi-word forms get their own families", () => {
  const formColors = ["White", "Orange", "Magenta", "Light Blue", "Yellow", "Lime", "Pink", "Gray"];
  const rows: Row[] = [
    ...formColors.map(name => ({
      id: `${name.toLowerCase().replaceAll(" ", "_")}_terracotta`,
      name: `${name} Terracotta`,
    })),
    ...formColors.map(name => ({
      id: `${name.toLowerCase().replaceAll(" ", "_")}_glazed_terracotta`,
      name: `${name} Glazed Terracotta`,
    })),
  ];

  const grouped = groupBlockRows(rows);
  expect(grouped.map(row => row.name)).toEqual(["Terracotta", "Glazed Terracotta"]);
  expect(grouped[1]?.family?.members.length).toBe(8);
});

test("bricks are not a family and raw copper stays separate", () => {
  const brickNames = [
    "Bricks",
    "Mud Bricks",
    "Nether Bricks",
    "Stone Bricks",
    "Deepslate Bricks",
    "Quartz Bricks",
    "Resin Bricks",
    "Tuff Bricks",
  ];
  const bricks = groupBlockRows(brickNames.map((name, index) => ({ id: `brick_${index}`, name })));
  expect(bricks.length).toBe(brickNames.length);
  expect(bricks.every(row => !row.family)).toBeTruthy();

  const copperNames = [
    "Chiseled Copper",
    "Block of Copper",
    "Cut Copper",
    "Exposed Copper",
    "Oxidized Copper",
    "Waxed Copper",
    "Weathered Copper",
    "Waxed Cut Copper",
    "Block of Raw Copper",
  ];
  const copper = groupBlockRows(copperNames.map((name, index) => ({ id: `copper_${index}`, name })));
  const family = copper.find(row => row.rowKey === "family:copper");

  expect(copper.length).toBe(2);
  expect(family?.family?.members.length).toBe(8);
  expect(family?.family?.members.map(member => member.name)).toEqual([
    "Block of Copper",
    "Chiseled Copper",
    "Cut Copper",
    "Waxed Copper",
    "Waxed Cut Copper",
    "Exposed Copper",
    "Weathered Copper",
    "Oxidized Copper",
  ]);
  expect(family?.family?.members.every(member => !member.name.includes("Raw"))).toBeTruthy();
  expect(copper.some(row => row.name === "Block of Raw Copper")).toBeTruthy();
});

test("groups copper golem statues by oxidation state", () => {
  const names = [
    "Copper Golem Statue",
    "Exposed Copper Golem Statue",
    "Oxidized Copper Golem Statue",
    "Waxed Copper Golem Statue",
    "Waxed Exposed Copper Golem Statue",
    "Waxed Oxidized Copper Golem Statue",
    "Waxed Weathered Copper Golem Statue",
    "Weathered Copper Golem Statue",
  ];

  const rows = groupBlockRows(names.map((name, index) => ({ id: `golem_${index}`, name })));

  expect(rows.length).toBe(1);
  expect(rows[0]?.name).toBe("Copper Golem Statues");
  expect(rows[0]?.family?.members.map(member => member.name)).toEqual([
    "Copper Golem Statue",
    "Waxed Copper Golem Statue",
    "Exposed Copper Golem Statue",
    "Waxed Exposed Copper Golem Statue",
    "Weathered Copper Golem Statue",
    "Waxed Weathered Copper Golem Statue",
    "Oxidized Copper Golem Statue",
    "Waxed Oxidized Copper Golem Statue",
  ]);
});

test("groups copper chains, bars, chests, lanterns, grates and lightning rods by oxidation state", () => {
  const forms: [string, string, string][] = [
    ["Chain", "Chains", "Copper Chains"],
    ["Bars", "Bars", "Copper Bars"],
    ["Chest", "Chests", "Copper Chests"],
    ["Lantern", "Lanterns", "Copper Lanterns"],
    ["Grate", "Grates", "Copper Grates"],
    ["Lightning Rod", "Lightning Rods", "Lightning Rods"],
  ];
  const states = ["", "Exposed ", "Weathered ", "Oxidized "];
  const memberNames = (form: string) =>
    states.flatMap(state => [`${state}Copper ${form}`, `Waxed ${state}Copper ${form}`]);
  const names = forms.flatMap(([form]) => memberNames(form));

  const grouped = groupBlockRows(names.map((name, index) => ({ id: `copper_${index}`, name })));

  expect(grouped.map(row => row.name)).toEqual(forms.map(([, , label]) => label));
  grouped.forEach((row, index) => {
    expect(row.family?.members.map(member => member.name)).toEqual(memberNames(forms[index]![0]));
  });

  // Iron, plain lanterns and end rods keep their own rows.
  const others = groupBlockRows([
    { id: "iron_chain", name: "Iron Chain" },
    { id: "iron_bars", name: "Iron Bars" },
    { id: "lantern", name: "Lantern" },
    { id: "end_rod", name: "End Rod" },
  ]);
  expect(others.every(row => !row.family)).toBeTruthy();
});

test("groups heads and skulls, leaving the piston head alone", () => {
  const names = [
    "Creeper Head",
    "Creeper Wall Head",
    "Dragon Head",
    "Dragon Wall Head",
    "Piglin Head",
    "Piglin Wall Head",
    "Player Head",
    "Player Wall Head",
    "Skeleton Skull",
    "Skeleton Wall Skull",
    "Wither Skeleton Skull",
    "Wither Skeleton Wall Skull",
    "Zombie Head",
    "Zombie Wall Head",
  ];
  const grouped = groupBlockRows([...names, "Piston Head"].map((name, index) => ({ id: `head_${index}`, name })));

  expect(grouped.length).toBe(2);
  expect(grouped[0]?.name).toBe("Heads");
  expect(grouped[0]?.family?.members.map(member => member.name)).toEqual([
    "Player Head",
    "Creeper Head",
    "Dragon Head",
    "Skeleton Skull",
    "Wither Skeleton Skull",
    "Zombie Head",
    "Piglin Head",
    "Player Wall Head",
    "Creeper Wall Head",
    "Dragon Wall Head",
    "Skeleton Wall Skull",
    "Wither Skeleton Wall Skull",
    "Zombie Wall Head",
    "Piglin Wall Head",
  ]);
  expect(grouped[1]?.name).toBe("Piston Head");
});

test("removes straw beds and moss carpets, and groups cakes with candles", () => {
  const beds = [...colorNames.map(color => `${color} Bed`), "Straw Bed"];
  const bedRows = groupBlockRows(
    beds.map((name, index) => ({
      id: `bed_${index}`,
      name,
      blockTags: name === "Straw Bed" ? [] : ["beds"],
    })),
  );
  const bedFamily = bedRows.find(row => row.rowKey === "family:bed");
  expect(bedFamily?.family?.members.length).toBe(8);
  expect(bedRows.some(row => row.name === "Straw Bed")).toBeTruthy();

  const candles = [
    ...colorNames.map(color => `${color} Candle`),
    "Cake with Candle",
    ...colorNames.map(color => `Cake with ${color} Candle`),
  ];
  const candleRows = groupBlockRows(
    candles.map((name, index) => ({
      id: `candle_${index}`,
      name,
      blockTags: name.startsWith("Cake with ") ? ["candle_cakes"] : ["candles"],
    })),
  );
  const candleFamily = candleRows.find(row => row.rowKey === "family:candle");
  const cakeFamily = candleRows.find(row => row.rowKey === "family:cake with candle");
  expect(candleFamily?.family?.members.length).toBe(8);
  expect(cakeFamily?.name).toBe("Cakes with Candles");
  expect(cakeFamily?.family?.members.length).toBe(9);
  expect(candleRows.every(row => !String(row.name).startsWith("Cake with "))).toBeTruthy();

  const carpets = [...colorNames.map(color => `${color} Carpet`), "Moss Carpet", "Pale Moss Carpet"];
  const carpetRows = groupBlockRows(
    carpets.map((name, index) => ({
      id: `carpet_${index}`,
      name,
      blockTags: name.endsWith("Moss Carpet") ? [] : ["wool_carpets"],
    })),
  );
  const carpetFamily = carpetRows.find(row => row.rowKey === "family:carpet");
  expect(carpetFamily?.family?.members.length).toBe(8);
  expect(carpetRows.some(row => row.name === "Moss Carpet")).toBeTruthy();
  expect(carpetRows.some(row => row.name === "Pale Moss Carpet")).toBeTruthy();
});

test("combines corals and adds copper bulbs and flower pots", () => {
  const coralForms = ["Coral", "Coral Block", "Coral Fan", "Coral Wall Fan"];
  const coralColors = ["Brain", "Bubble", "Fire", "Horn", "Tube"];
  const coralRows = [
    ...coralColors.flatMap(color => coralForms.map(form => `${color} ${form}`)),
    ...coralColors.flatMap(color => coralForms.map(form => `Dead ${color} ${form}`)),
  ];
  const corals = groupBlockRows(coralRows.map((name, index) => ({ id: `coral_${index}`, name })));
  expect(corals.map(row => row.name)).toEqual(["Corals", "Coral Blocks", "Coral Fans"]);
  expect(corals[0]?.family?.members.length).toBe(10);
  expect(corals[1]?.family?.members.length).toBe(10);
  expect(corals[2]?.family?.members.length).toBe(20);
  expect(corals[0]?.family?.members.map(member => member.name)).toEqual([
    "Tube Coral",
    "Brain Coral",
    "Bubble Coral",
    "Fire Coral",
    "Horn Coral",
    "Dead Tube Coral",
    "Dead Brain Coral",
    "Dead Bubble Coral",
    "Dead Fire Coral",
    "Dead Horn Coral",
  ]);
  expect(corals[1]?.family?.members.map(member => member.name)).toEqual([
    "Tube Coral Block",
    "Brain Coral Block",
    "Bubble Coral Block",
    "Fire Coral Block",
    "Horn Coral Block",
    "Dead Tube Coral Block",
    "Dead Brain Coral Block",
    "Dead Bubble Coral Block",
    "Dead Fire Coral Block",
    "Dead Horn Coral Block",
  ]);
  expect(corals[2]?.family?.members.map(member => member.name)).toEqual([
    "Tube Coral Fan",
    "Brain Coral Fan",
    "Bubble Coral Fan",
    "Fire Coral Fan",
    "Horn Coral Fan",
    "Tube Coral Wall Fan",
    "Brain Coral Wall Fan",
    "Bubble Coral Wall Fan",
    "Fire Coral Wall Fan",
    "Horn Coral Wall Fan",
    "Dead Tube Coral Fan",
    "Dead Brain Coral Fan",
    "Dead Bubble Coral Fan",
    "Dead Fire Coral Fan",
    "Dead Horn Coral Fan",
    "Dead Tube Coral Wall Fan",
    "Dead Brain Coral Wall Fan",
    "Dead Bubble Coral Wall Fan",
    "Dead Fire Coral Wall Fan",
    "Dead Horn Coral Wall Fan",
  ]);

  const ores = [
    "Coal Ore",
    "Copper Ore",
    "Diamond Ore",
    "Emerald Ore",
    "Gold Ore",
    "Iron Ore",
    "Redstone Ore",
    "Quartz Ore",
  ];
  const oreRows = groupBlockRows(ores.map((name, index) => ({ id: `ore_${index}`, name })));
  expect(oreRows.every(row => !row.family)).toBeTruthy();

  const bulbs = [
    "Copper Bulb",
    "Exposed Copper Bulb",
    "Oxidized Copper Bulb",
    "Weathered Copper Bulb",
    "Waxed Copper Bulb",
    "Waxed Exposed Copper Bulb",
    "Waxed Oxidized Copper Bulb",
    "Waxed Weathered Copper Bulb",
  ];
  const bulbRows = groupBlockRows(bulbs.map((name, index) => ({ id: `bulb_${index}`, name })));
  expect(bulbRows.length).toBe(1);
  expect(bulbRows[0]?.name).toBe("Copper Bulbs");
  expect(bulbRows[0]?.family?.members.map(member => member.name)).toEqual([
    "Copper Bulb",
    "Waxed Copper Bulb",
    "Exposed Copper Bulb",
    "Waxed Exposed Copper Bulb",
    "Weathered Copper Bulb",
    "Waxed Weathered Copper Bulb",
    "Oxidized Copper Bulb",
    "Waxed Oxidized Copper Bulb",
  ]);

  const pots = [
    "Flower Pot",
    "Potted Allium",
    "Potted Azalea",
    "Potted Bamboo",
    "Potted Cactus",
    "Potted Fern",
    "Potted Oak Sapling",
    "Potted Poppy",
    "Potted Red Mushroom",
  ];
  const potRows = groupBlockRows(pots.map((name, index) => ({ id: `pot_${index}`, name, blockTags: ["flower_pots"] })));
  expect(potRows.length).toBe(1);
  expect(potRows[0]?.name).toBe("Flower Pot");
  expect(potRows[0]?.family?.members.length).toBe(9);
});

test("unifies doors into one family, ordered by material", () => {
  const wooden = [
    "Acacia Door",
    "Bamboo Door",
    "Birch Door",
    "Cherry Door",
    "Crimson Door",
    "Dark Oak Door",
    "Jungle Door",
    "Mangrove Door",
    "Oak Door",
    "Pale Oak Door",
    "Poplar Door",
    "Spruce Door",
    "Warped Door",
  ];
  const copper = [
    "Copper Door",
    "Exposed Copper Door",
    "Oxidized Copper Door",
    "Weathered Copper Door",
    "Waxed Copper Door",
    "Waxed Exposed Copper Door",
    "Waxed Oxidized Copper Door",
    "Waxed Weathered Copper Door",
  ];
  const names = [...wooden, ...copper, "Iron Door"];

  const grouped = groupBlockRows(names.map((name, index) => ({ id: `door_${index}`, name })));

  expect(grouped.map(row => [row.name, row.family?.members.length])).toEqual([["Doors", 22]]);
  expect(grouped[0]?.family?.members.map(member => member.name)).toEqual([
    "Oak Door",
    "Spruce Door",
    "Birch Door",
    "Jungle Door",
    "Acacia Door",
    "Dark Oak Door",
    "Mangrove Door",
    "Pale Oak Door",
    "Poplar Door",
    "Cherry Door",
    "Crimson Door",
    "Warped Door",
    "Bamboo Door",
    "Copper Door",
    "Waxed Copper Door",
    "Exposed Copper Door",
    "Waxed Exposed Copper Door",
    "Weathered Copper Door",
    "Waxed Weathered Copper Door",
    "Oxidized Copper Door",
    "Waxed Oxidized Copper Door",
    "Iron Door",
  ]);
});

test("orders trapdoors by material in one family", () => {
  const wooden = ["Oak", "Spruce", "Birch", "Bamboo"];
  const copper = ["Copper", "Exposed Copper", "Oxidized Copper", "Waxed Copper"];
  const names = [
    ...wooden.map(wood => `${wood} Trapdoor`),
    ...copper.map(copperName => `${copperName} Trapdoor`),
    "Iron Trapdoor",
  ];

  const grouped = groupBlockRows(names.map((name, index) => ({ id: `trapdoor_${index}`, name })));

  expect(grouped.map(row => [row.name, row.family?.members.length])).toEqual([["Trapdoors", 9]]);
  expect(grouped[0]?.family?.members.map(member => member.name)).toEqual([
    "Oak Trapdoor",
    "Spruce Trapdoor",
    "Birch Trapdoor",
    "Bamboo Trapdoor",
    "Copper Trapdoor",
    "Waxed Copper Trapdoor",
    "Exposed Copper Trapdoor",
    "Oxidized Copper Trapdoor",
    "Iron Trapdoor",
  ]);
});

test("orders stairs and slabs by material", () => {
  const stairs = [
    "Stone Stairs",
    "White Concrete Stairs",
    "Black Wool Stairs",
    "Oxidized Cut Copper Stairs",
    "Cut Copper Stairs",
    "Birch Stairs",
    "Oak Stairs",
    "Andesite Stairs",
    "Black Concrete Stairs",
    "White Wool Stairs",
    "Exposed Cut Copper Stairs",
    "Spruce Stairs",
    "Deepslate Brick Stairs",
    "Brick Stairs",
    "End Stone Brick Stairs",
  ];
  const slabs = [
    "Stone Slab",
    "Black Concrete Slab",
    "Black Wool Slab",
    "Cut Copper Slab",
    "Petrified Oak Slab",
    "Spruce Slab",
    "Oak Slab",
    "Andesite Slab",
    "Deepslate Tile Slab",
    "Cut Red Sandstone Slab",
  ];
  // The stone group is identified by its values, so the synthetic rows need them.
  const strengths: Record<string, [number, number]> = {
    "Stone Stairs": [1.5, 6],
    "Andesite Stairs": [1.5, 6],
    "Stone Slab": [2, 6],
    "Andesite Slab": [1.5, 6],
    "Petrified Oak Slab": [2, 6],
    "Deepslate Brick Stairs": [3.5, 6],
    "Deepslate Tile Slab": [3.5, 6],
    "Brick Stairs": [2, 6],
    "End Stone Brick Stairs": [3, 9],
    "Cut Red Sandstone Slab": [2, 0.8],
  };

  const grouped = groupBlockRows(
    [...stairs, ...slabs].map((name, index) => ({
      id: `material_${index}`,
      name,
      destroyTime: strengths[name]?.[0] ?? 0,
      explosionResistance: strengths[name]?.[1] ?? 0,
    })),
  );
  const memberNames = (key: string) =>
    grouped.find(row => row.rowKey === key)?.family?.members.map(member => member.name);

  expect(memberNames("family:stairs")).toEqual([
    "Oak Stairs",
    "Spruce Stairs",
    "Birch Stairs",
    "Cut Copper Stairs",
    "Exposed Cut Copper Stairs",
    "Oxidized Cut Copper Stairs",
    "Black Wool Stairs",
    "White Wool Stairs",
    "Black Concrete Stairs",
    "White Concrete Stairs",
    "Andesite Stairs",
    "Stone Stairs",
    "Brick Stairs",
    "Deepslate Brick Stairs",
    "End Stone Brick Stairs",
  ]);
  expect(memberNames("family:slab")).toEqual([
    "Oak Slab",
    "Spruce Slab",
    "Cut Copper Slab",
    "Black Wool Slab",
    "Black Concrete Slab",
    "Andesite Slab",
    "Petrified Oak Slab",
    "Stone Slab",
    "Deepslate Tile Slab",
    "Cut Red Sandstone Slab",
  ]);
});

test("orders walls by material", () => {
  const walls: [string, number, number][] = [
    ["Brick Wall", 2, 6],
    ["Cobblestone Wall", 2, 6],
    ["Nether Brick Wall", 2, 6],
    ["Red Nether Brick Wall", 2, 6],
    ["Sandstone Wall", 0.8, 0.8],
    ["End Stone Brick Wall", 3, 9],
    ["Deepslate Brick Wall", 3.5, 6],
    ["Polished Deepslate Wall", 3.5, 6],
    ["Stone Brick Wall", 1.5, 6],
    ["Granite Wall", 1.5, 6],
    ["Andesite Wall", 1.5, 6],
  ];

  const grouped = groupBlockRows(
    walls.map(([name, destroyTime, explosionResistance], index) => ({
      id: `wall_${index}`,
      name,
      destroyTime,
      explosionResistance,
    })),
  );

  expect(grouped.map(row => [row.name, row.family?.members.length])).toEqual([["Walls", 11]]);
  expect(grouped[0]?.family?.members.map(member => member.name)).toEqual([
    "Andesite Wall",
    "Granite Wall",
    "Stone Brick Wall",
    "Brick Wall",
    "Cobblestone Wall",
    "Nether Brick Wall",
    "Red Nether Brick Wall",
    "Deepslate Brick Wall",
    "Polished Deepslate Wall",
    "End Stone Brick Wall",
    "Sandstone Wall",
  ]);
});

test("splits signs and hanging signs into separate families", () => {
  const woods = ["Oak", "Spruce", "Birch", "Jungle", "Acacia", "Dark Oak", "Mangrove", "Pale Oak"];
  const names = woods.flatMap(wood => [
    `${wood} Sign`,
    `${wood} Wall Sign`,
    `${wood} Hanging Sign`,
    `${wood} Wall Hanging Sign`,
  ]);

  const grouped = groupBlockRows(names.map((name, index) => ({ id: `sign_${index}`, name })));

  expect(grouped.map(row => [row.name, row.family?.members.length])).toEqual([
    ["Signs", 16],
    ["Hanging Signs", 16],
  ]);
  expect(grouped[0]?.family?.members.every(member => !member.name.includes("Hanging"))).toBeTruthy();
  expect(grouped[1]?.family?.members.every(member => member.name.includes("Hanging"))).toBeTruthy();

  for (const row of grouped) {
    const members = row.family?.members ?? [];
    expect(members.slice(0, 8).every(member => !member.name.includes("Wall"))).toBeTruthy();
    expect(members.slice(8).every(member => member.name.includes("Wall"))).toBeTruthy();
  }
});

test("separates wall banners from standing banners", () => {
  const names = colorNames.flatMap(color => [`${color} Banner`, `${color} Wall Banner`]);

  const grouped = groupBlockRows(names.map((name, index) => ({ id: `banner_${index}`, name })));

  expect(grouped.map(row => [row.name, row.family?.members.length])).toEqual([["Banners", 16]]);
  const members = grouped[0]?.family?.members ?? [];
  expect(members.slice(0, 8).every(member => !member.name.includes("Wall"))).toBeTruthy();
  expect(members.slice(8).every(member => member.name.includes("Wall"))).toBeTruthy();
});

test("family text search matches member names and ids", () => {
  const stairs = groupBlockRows(baseRows).find(row => row.rowKey === "family:stairs");
  if (!stairs) expect.unreachable();

  expect(matchesText(stairs, "birch")).toBe(true);
  expect(matchesText(stairs, "oak_stairs")).toBe(true);
  expect(matchesText(stairs, "glowstone")).toBe(false);
});

test("groups entity families, including rafts", () => {
  const entityRows: Row[] = [
    { id: "minecart", name: "Minecart" },
    { id: "chest_minecart", name: "Minecart with Chest" },
    { id: "oak_boat", name: "Oak Boat" },
    { id: "bamboo_raft", name: "Bamboo Raft" },
    { id: "oak_chest_boat", name: "Oak Boat with Chest" },
    { id: "bamboo_chest_raft", name: "Bamboo Raft with Chest" },
    { id: "cow", name: "Cow" },
  ];

  const grouped = groupEntityRows(entityRows);
  expect(grouped.map(row => [row.name, row.family?.members.map(member => member.name)])).toEqual([
    ["Minecarts", ["Minecart", "Minecart with Chest"]],
    ["Boats", ["Oak Boat", "Bamboo Raft"]],
    ["Chest Boats", ["Oak Boat with Chest", "Bamboo Raft with Chest"]],
    ["Cow", undefined],
  ]);
});

test("grouping a dataset clears cached facets", () => {
  const dataset: Dataset = {
    name: "blocks",
    version: "test",
    rows: baseRows,
    fields: [],
    facets: new Map([["name", { values: [] }]]),
    mapColors: {},
    emojis: {},
    tagBlocks: new Map(),
  };

  const grouped = groupDataset(dataset);
  expect(grouped.rows.length).toBe(2);
  expect(grouped.facets.size).toBe(0);
  expect(grouped.rows).not.toBe(dataset.rows);
});

test("grouping an entity dataset merges entity families", () => {
  const dataset: Dataset = {
    name: "entities",
    version: "test",
    rows: [
      { id: "minecart", name: "Minecart" },
      { id: "chest_minecart", name: "Minecart with Chest" },
      { id: "cow", name: "Cow" },
    ],
    fields: [],
    facets: new Map(),
    mapColors: {},
    emojis: {},
    tagBlocks: new Map(),
  };

  const grouped = groupDataset(dataset);
  expect(grouped.rows.map(row => row.name)).toEqual(["Minecarts", "Cow"]);
});
