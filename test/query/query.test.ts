import { expect, test } from "vitest";

import { getFieldMeta } from "#data/fields.ts";
import { evaluateQuery, matchesText } from "#lib/query/evaluate.ts";
import { parseQuery } from "#lib/query/parse.ts";
import { canBePlaced, supportFieldKeys, supportsBlock } from "#lib/query/support.ts";
import type { QueryField, RowLike } from "#lib/query/types.ts";

const fields: QueryField[] = [
  { key: "id", kind: "string", nullable: false },
  { key: "name", kind: "string", nullable: false },
  { key: "destroyTime", kind: "number", nullable: false },
  { key: "liquid", kind: "boolean", nullable: false },
  { key: "lightEmission", kind: "mixed", nullable: false },
  { key: "blockTags", kind: "array", nullable: false },
  { key: "soundType", kind: "string", nullable: false },
  { key: "preferredTool", kind: "string", nullable: true },
  { key: "toolTierRequired", kind: "string", nullable: true },
  { key: "mapColor", kind: "object", nullable: false },
  { key: "placementConditions", kind: "mixed", nullable: true },
];

const rangeFields: QueryField[] = [
  { key: "id", kind: "string", nullable: false },
  { key: "name", kind: "string", nullable: false },
  { key: "health", kind: "number", nullable: true },
];

const rangeRows: RowLike[] = [
  { id: "horse", name: "Horse", health: [[15, 30]] },
  { id: "allay", name: "Allay", health: 20 },
  { id: "ender_dragon", name: "Ender Dragon", health: [[40, 100]] },
  { id: "future", name: "Future", health: [20, [40, 100], 150] },
];

const rangeContext = { rangeFields: new Set(["health"]) };

const rows: RowLike[] = [
  {
    id: "stone",
    name: "Stone",
    destroyTime: 1.5,
    liquid: false,
    lightEmission: 0,
    blockTags: ["mineable/pickaxe"],
    soundType: "stone",
    preferredTool: "pickaxe",
    mapColor: "stone",
  },
  {
    id: "water",
    name: "Water",
    destroyTime: 100,
    liquid: true,
    lightEmission: 0,
    blockTags: ["mineable/shovel"],
    soundType: "stone",
    mapColor: "water",
  },
  {
    id: "glowstone",
    name: "Glowstone",
    destroyTime: 0.3,
    liquid: false,
    lightEmission: 15,
    blockTags: ["mineable/pickaxe"],
    soundType: "glass",
    preferredTool: "pickaxe",
    toolTierRequired: "diamond",
    mapColor: { "waterlogged=false": "color_yellow", "waterlogged=true": { "type=bottom": "water" } },
  },
  {
    id: "candle",
    name: "Candle",
    destroyTime: 0.1,
    liquid: false,
    lightEmission: { "lit=true": 3, "lit=false": 0 },
    blockTags: [],
    soundType: "wool",
    mapColor: "color_orange",
  },
];

function parse(query: string) {
  return parseQuery(query, fields);
}

function valueExists(_field: QueryField, value: string | number | boolean | null): boolean {
  return ["true", "false", "partial"].includes(String(value));
}

function run(query: string): RowLike[] {
  const result = parse(query);
  expect(result.error, result.error?.message ?? "").toBe(null);
  expect(result.ast).toBeTruthy();
  return rows.filter(row => evaluateQuery(result.ast!, row));
}

function runRange(query: string): RowLike[] {
  const result = parseQuery(query, rangeFields);
  expect(result.error, result.error?.message ?? "").toBe(null);
  return rangeRows.filter(row => evaluateQuery(result.ast!, row, rangeContext));
}

test("parentheses and NOT precedence", () => {
  const result = run("(destroyTime > 1 AND NOT (liquid = false))");
  expect(result.map(row => row.id)).toEqual(["water"]);
});

test("NOT binds to the comparison", () => {
  expect(run("destroyTime > 1 AND NOT liquid = false").map(row => row.id)).toEqual(["water"]);
});

test("AND binds tighter than OR", () => {
  expect(run("destroyTime > 50 OR destroyTime > 1 AND liquid = false").map(row => row.id)).toEqual(["stone", "water"]);
});

test("implicit AND between adjacent conditions", () => {
  expect(run("destroyTime > 1 liquid = false").map(row => row.id)).toEqual(["stone"]);
});

test("free text matches names and IDs, and OR works", () => {
  expect(run("stone OR glowstone").map(row => row.id)).toEqual(["stone", "glowstone"]);
  expect(run('"water"').map(row => row.id)).toEqual(["water"]);
});

test("free text matches names and IDs but not array values", () => {
  expect(run("stone").map(row => row.id)).toEqual(["stone", "glowstone"]);
  expect(run("pickaxe").map(row => row.id)).toEqual([]);
});

test("free text tolerates typos in names", () => {
  const bricks = { id: "polished_blackstone_bricks", name: "Polished Blackstone Bricks" };
  expect(matchesText(bricks, "polished blackstne bricks")).toBe(true);
  expect(matchesText(bricks, "polished blackstone bricks")).toBe(true);
  expect(matchesText(bricks, "stone")).toBe(true);
  expect(matchesText({ id: "water", name: "Water" }, "stone")).toBe(false);
});

test("a bare boolean property means = true", () => {
  expect(run("liquid").map(row => row.id)).toEqual(["water"]);
  expect(run("NOT liquid").length).toBe(3);
});

test("a bare non-boolean property needs an operator", () => {
  const result = parse("destroyTime");
  expect(result.error?.message ?? "").toMatch(/needs an operator/);
  expect(result.error?.field).toBe("destroyTime");
  expect(parse('"destroyTime"').error).toBe(null);
  expect(run('"destroyTime"').length).toBe(0);
});

test("bare identifiers and strings compare case-insensitively", () => {
  expect(run("soundType = WOOL").map(row => row.id)).toEqual(["candle"]);
  expect(run("id = water").map(row => row.id)).toEqual(["water"]);
});

test("id comparisons accept ids without a namespace", () => {
  expect(run("id = stone").map(row => row.id)).toEqual(["stone"]);
  expect(run("id IN [stone, water]").map(row => row.id)).toEqual(["stone", "water"]);
  expect(run("id != stone").map(row => row.id)).toEqual(["water", "glowstone", "candle"]);
});

test("arrays support equality and contains", () => {
  expect(run('blockTags = "mineable/pickaxe"').map(row => row.id)).toEqual(["stone", "glowstone"]);
  expect(run("blockTags ~ mineable").length).toEqual(3);
});

test("conditional object values are searched through their leaves", () => {
  expect(run("lightEmission > 0").map(row => row.id)).toEqual(["glowstone", "candle"]);
  expect(run("mapColor ~ water").map(row => row.id)).toEqual(["water", "glowstone"]);
});

test("value comparisons accept the spaced display label", () => {
  expect(run('mapColor = "Color Yellow"').map(row => row.id)).toEqual(["glowstone"]);
  expect(run('mapColor = "Yellow"').map(row => row.id)).toEqual(["glowstone"]);
  expect(run('mapColor ~ "Yellow"').map(row => row.id)).toEqual(["glowstone"]);
});

test("value comparisons accept overridden display labels", () => {
  const labelFields: QueryField[] = [
    { key: "instrument", kind: "string", nullable: false },
    { key: "pushReaction", kind: "string", nullable: false },
  ];
  const row = { id: "note", instrument: "basedrum", pushReaction: "immoveable" };
  const instrument = parseQuery('instrument = "Bass Drum"', labelFields);
  const pushReaction = parseQuery('pushReaction = "Immoveable"', labelFields);
  expect(instrument.error).toBe(null);
  expect(pushReaction.error).toBe(null);
  expect(evaluateQuery(instrument.ast!, row)).toBe(true);
  expect(evaluateQuery(pushReaction.ast!, row)).toBe(true);
});

test("missing values compare to null", () => {
  expect(run("toolTierRequired = null").map(row => row.id)).toEqual(["stone", "water", "candle"]);
  expect(run("toolTierRequired != null").map(row => row.id)).toEqual(["glowstone"]);
});

test("not-equal and not-contains match rows without the value, like NOT", () => {
  expect(run('preferredTool != "pickaxe"').map(row => row.id)).toEqual(["water", "candle"]);
  expect(run('preferredTool != "pickaxe"').length).toBe(run('NOT preferredTool = "pickaxe"').length);
  expect(run('preferredTool !~ "pick"').length).toBe(run('NOT preferredTool ~ "pick"').length);
});

test("IN lists and numeric comparisons", () => {
  expect(run('preferredTool IN ["pickaxe", "axe"]').map(row => row.id)).toEqual(["stone", "glowstone"]);
  expect(run("destroyTime <= 0.3").map(row => row.id)).toEqual(["glowstone", "candle"]);
});

test("ranges match the values they can hold", () => {
  expect(runRange("health = 20").map(row => row.id)).toEqual(["horse", "allay", "future"]);
  expect(runRange("health = 60").map(row => row.id)).toEqual(["ender_dragon", "future"]);
  expect(runRange("health != 20").map(row => row.id)).toEqual(["ender_dragon"]);
  expect(runRange("health IN [20, 60]").map(row => row.id)).toEqual(["horse", "allay", "ender_dragon", "future"]);
});

test("a disjoint range matches only its own intervals", () => {
  expect(runRange("health = 30").map(row => row.id)).toEqual(["horse"]);
  expect(runRange("health = 75").map(row => row.id)).toEqual(["ender_dragon", "future"]);
  expect(runRange("health = 120").map(row => row.id)).toEqual([]);
  expect(runRange("health > 130").map(row => row.id)).toEqual(["future"]);
});

test("range ordering matches when any possible value qualifies", () => {
  expect(runRange("health > 20").map(row => row.id)).toEqual(["horse", "ender_dragon", "future"]);
  expect(runRange("health <= 20").map(row => row.id)).toEqual(["horse", "allay", "future"]);
  expect(runRange("health < 20").map(row => row.id)).toEqual(["horse"]);
  expect(runRange("health >= 20").map(row => row.id)).toEqual(["horse", "allay", "ender_dragon", "future"]);
  expect(runRange("NOT health > 20").map(row => row.id)).toEqual(["allay"]);

  // Excluding the opposite restores the old "every possible value" behaviour.
  expect(runRange("health >= 20 AND NOT health < 20").map(row => row.id)).toEqual(["allay", "ender_dragon", "future"]);
});

test("case-insensitive keywords", () => {
  expect(run("destroyTime > 50 or liquid = true").map(row => row.id)).toEqual(["water"]);
});

test("source spans cover the full comparison", () => {
  const result = parse("destroyTime > 1");
  if (!result.ast) expect.unreachable();
  expect(result.ast.type).toBe("compare");
  expect(result.ast.start).toBe(0);
  expect(result.ast.end).toBe(15);
});

test("unknown fields report the field name", () => {
  const result = parse("foo = 1");
  expect(result.error?.field).toBe("foo");
  expect(result.error?.message ?? "").toMatch(/Unknown property/);
});

test("type errors are rejected", () => {
  expect(parse('destroyTime = "soon"').error?.message ?? "").toMatch(/Expected a number/);
  expect(parse('soundType > "wood"').error?.message ?? "").toMatch(/not supported/);
  expect(parse("blockTags > 1").error?.message ?? "").toMatch(/not supported/);
});

test("unknown exact values are rejected when the dataset supplies a value check", () => {
  const effect: QueryField = { key: "effect", kind: "mixed", nullable: false };

  expect(parseQuery("effect = foo", [effect], { valueExists }).error?.message ?? "").toMatch(/Unknown value 'foo'/);
  expect(parseQuery("effect = partial", [effect], { valueExists }).error).toBe(null);
  expect(parseQuery("effect IN [partial, foo]", [effect], { valueExists }).error?.message ?? "").toMatch(
    /Unknown value 'foo'/,
  );
  // Substring matching and comparisons do not name an exact value.
  expect(parseQuery("effect ~ fo", [effect], { valueExists }).error).toBe(null);
  expect(parseQuery("effect > foo", [effect], { valueExists }).error).toBe(null);
});

test("declared literals are accepted beside the field kind", () => {
  const sticky: QueryField = { key: "sticky", kind: "boolean", literals: ["partial"], nullable: false };

  expect(parseQuery("sticky = partial", [sticky]).error).toBe(null);
  expect(parseQuery("sticky = PARTIAL", [sticky]).error).toBe(null);
  expect(parseQuery("sticky IN [true, partial]", [sticky]).error).toBe(null);
  expect(parseQuery("sticky = foo", [sticky]).error?.message ?? "").toMatch(/Expected true or false/);
});

test("unterminated strings and stray tokens are rejected", () => {
  expect(parse('name = "stone').error?.message ?? "").toMatch(/Unterminated string/);
  expect(parse("(destroyTime > 1").error?.message ?? "").toMatch(/Expected '\)'/);
  expect(parse("destroyTime >").error).not.toBe(null);
  expect(parse("destroyTime > 1 AND").error).not.toBe(null);
  expect(parse("destroyTime > 1 OR").error).not.toBe(null);
});

test("repeated logical keywords are rejected", () => {
  expect(parse("foo AND AND bar").error?.message ?? "").toMatch(/Unexpected 'AND'/);
  expect(parse("foo OR OR bar").error?.message ?? "").toMatch(/Unexpected 'OR'/);
  expect(parse("foo AND IN bar").error?.message ?? "").toMatch(/Unexpected 'IN'/);
});

test("empty queries are valid no-ops", () => {
  const result = parse("   ");
  expect(result.ast).toBe(null);
  expect(result.error).toBe(null);
});

test("property aliases resolve to their canonical fields", () => {
  const aliasFields: QueryField[] = ["pushable", "conductsRedstone"].map(key =>
    Object.assign({}, getFieldMeta("blocks", key), { kind: "boolean" as const, nullable: false }),
  );
  const result = parseQuery("movable AND conductive", aliasFields);
  expect(result.error, result.error?.message ?? "").toBe(null);
  const aliasRows: RowLike[] = [
    { pushable: true, conductsRedstone: true },
    { pushable: true, conductsRedstone: false },
  ];
  expect(aliasRows.filter(row => evaluateQuery(result.ast!, row))).toEqual([aliasRows[0]]);
  expect(parseQuery("moveable", aliasFields).error).toBe(null);
});

const supportTargets: Record<string, RowLike> = {
  torch: {
    id: "torch",
    placementConditions: [[{ relation: "below", predicate: "topFaceCenter" }]],
  },
  lever: {
    id: "lever",
    placementConditions: [[{ relation: "attached", predicate: "full" }]],
  },
  sapling: {
    id: "sapling",
    placementConditions: [[{ relation: "below", predicate: "tag=supports_vegetation" }]],
  },
  cactus: {
    id: "cactus",
    placementConditions: [
      [
        { relation: "below", predicate: "self" },
        { relation: "below", predicate: "tag=supports_cactus" },
      ],
      [{ relation: "above", predicate: "liquid", negated: true }],
      [{ relation: "sides", predicate: "lava", negated: true }],
      [{ relation: "sides", predicate: "solid", negated: true }],
    ],
  },
  carpet: {
    id: "carpet",
    placementConditions: [[{ relation: "below", predicate: "air", negated: true }]],
  },
  crop: {
    id: "crop",
    placementConditions: [[{ relation: "below", predicate: "tag=supports_vegetation" }], [{ predicate: "light>=8" }]],
  },
  complex: { id: "complex", placementConditions: null },
  anywhere: { id: "anywhere", placementConditions: [] },
  door: {
    id: "door",
    placementConditions: {
      "half=upper": [[{ relation: "below", predicate: "self" }]],
      "half=lower": [[{ relation: "below", predicate: "topFaceFull" }]],
    },
  },
  redstone_wire: {
    id: "redstone_wire",
    placementConditions: [
      [
        { relation: "below", predicate: "block=hopper" },
        { relation: "below", predicate: "topFaceFull" },
      ],
    ],
  },
};

const supportRows: RowLike[] = [
  {
    id: "stone",
    name: "Stone",
    topFaceFull: true,
    topFaceCenter: true,
    topFaceRim: true,
    bottomFaceFull: true,
    bottomFaceCenter: true,
    sideFaceFull: true,
    legacySolid: true,
    blockTags: ["supports_vegetation"],
  },
  {
    id: "fence",
    name: "Fence",
    topFaceFull: false,
    topFaceCenter: true,
    topFaceRim: true,
    bottomFaceFull: false,
    bottomFaceCenter: { "facing=north": true, "facing=south": false },
    sideFaceFull: false,
    legacySolid: true,
    blockTags: [],
  },
  {
    id: "glass",
    name: "Glass",
    topFaceFull: true,
    topFaceCenter: true,
    topFaceRim: true,
    bottomFaceFull: true,
    bottomFaceCenter: true,
    sideFaceFull: true,
    legacySolid: true,
    blockTags: [],
  },
];

function runSupport(query: string): RowLike[] {
  const result = parse(query);
  expect(result.error, result.error?.message ?? "").toBe(null);
  return supportRows.filter(row => evaluateQuery(result.ast!, row, { lookupBlock: id => supportTargets[id] }));
}

test("support terms match the target block's placement conditions", () => {
  expect(runSupport("supportsAbove torch").map(row => row.id)).toEqual(["stone", "fence", "glass"]);
  expect(runSupport("SUPPORTSABOVE torch").length).toBe(3);
  expect(runSupport("supportsSide lever").map(row => row.id)).toEqual(["stone", "glass"]);
  expect(runSupport("supportsAbove lever").map(row => row.id)).toEqual(["stone", "glass"]);
  expect(runSupport("supportsAbove sapling").map(row => row.id)).toEqual(["stone"]);
});

test("support terms tolerate conditional conditions and missing constraints", () => {
  expect(runSupport("supportsBelow torch").length).toBe(0);
  expect(runSupport("supportsSide torch").length).toBe(0);
  expect(runSupport("supportsAbove door").map(row => row.id)).toEqual(["stone", "glass"]);
  expect(runSupport("supportsAbove anywhere").length).toBe(3);
  expect(runSupport("supportsAbove complex").length).toBe(0);
  expect(runSupport("supportsAbove unknown").length).toBe(0);
});

function supportLookup(id: string): RowLike | undefined {
  return supportTargets[id];
}

test("support terms read clauses, negation and own-position checks", () => {
  const sand: RowLike = {
    id: "sand",
    topFaceCenter: true,
    topFaceFull: true,
    legacySolid: true,
    blockTags: ["supports_cactus"],
  };
  const stone: RowLike = {
    id: "stone",
    topFaceCenter: true,
    topFaceFull: true,
    legacySolid: true,
    blockTags: [],
  };

  expect(supportsBlock(sand, "supportsAbove", "cactus", supportLookup)).toBe(true);
  expect(supportsBlock(stone, "supportsAbove", "cactus", supportLookup)).toBe(false);
  expect(supportsBlock(stone, "supportsBelow", "torch", supportLookup)).toBe(false);
  expect(supportsBlock(stone, "supportsAbove", "carpet", supportLookup)).toBe(true);
  expect(supportsBlock(stone, "supportsAbove", "crop", supportLookup)).toBe(false);
  expect(supportsBlock({ ...stone, blockTags: ["supports_vegetation"] }, "supportsAbove", "crop", supportLookup)).toBe(
    true,
  );
});

test("canBePlaced terms check the row's own placement conditions", () => {
  expect(runPlaced("canBePlacedAbove stone").map(row => row.id)).toEqual(["torch", "lever"]);
  expect(runPlaced("canBePlacedAbove fence").length).toBe(0);
  expect(runPlaced("canBePlacedBelow stone").map(row => row.id)).toEqual(["lantern", "lever"]);
  expect(runPlaced("canBePlacedBelow fence").length).toBe(0);
  expect(runPlaced("canBePlacedSide stone").map(row => row.id)).toEqual(["lever"]);
  expect(runPlaced("canBePlacedSide fence").length).toBe(0);
  expect(runPlaced("canAttachTo stone").map(row => row.id)).toEqual(["lever"]);
  expect(runPlaced("canAttachTo fence").length).toBe(0);
  expect(runPlaced("CANBEPLACEDABOVE stone").map(row => row.id)).toEqual(["torch", "lever"]);
});

test("support queries pick the columns their conditions describe", () => {
  const available = new Set([
    "id",
    "blockTags",
    "placementConditions",
    "legacySolid",
    "liquid",
    "topFaceFull",
    "topFaceCenter",
    "topFaceRim",
    "bottomFaceFull",
    "bottomFaceCenter",
    "sideFaceFull",
  ]);
  const columnKeys = (query: string) => {
    const result = parse(query);
    expect(result.error, result.error?.message ?? "").toBe(null);
    return supportFieldKeys(
      result.ast,
      id => supportTargets[id],
      key => available.has(key),
    );
  };

  expect(columnKeys("supportsAbove torch")).toEqual(["topFaceCenter"]);
  expect(columnKeys("supportsAbove door")).toEqual(["topFaceFull"]);
  expect(columnKeys("supportsAbove lever")).toEqual(["topFaceFull"]);
  expect(columnKeys("supportsSide lever")).toEqual(["sideFaceFull"]);
  expect(columnKeys("supportsBelow cactus")).toEqual(["liquid"]);
  expect(columnKeys("supportsAbove cactus")).toEqual([]);
  // Tag-only conditions have no column, and the tag column must never be added.
  expect(columnKeys("supportsAbove sapling")).toEqual([]);
  // block=hopper is not a column; the top face is.
  expect(columnKeys("supportsAbove redstone_wire")).toEqual(["topFaceFull"]);
  expect(columnKeys("canBePlacedAbove torch")).toEqual(["placementConditions"]);
  expect(columnKeys("canAttachTo stone")).toEqual(["placementConditions"]);
});

test("attached terms follow the variant's face and wall-mounted forms", () => {
  const stone: RowLike = {
    id: "stone",
    topFaceFull: true,
    bottomFaceCenter: true,
    sideFaceFull: true,
    legacySolid: true,
  };
  const hopper: RowLike = {
    id: "hopper",
    topFaceFull: false,
    bottomFaceCenter: true,
    sideFaceFull: false,
    legacySolid: true,
  };
  const wallOnly: RowLike = {
    id: "wall_only",
    topFaceFull: false,
    bottomFaceCenter: false,
    sideFaceFull: true,
    legacySolid: true,
  };
  const lookup = (id: string) => ({ stone: stone, hopper: hopper, wall_only: wallOnly })[id];

  const wallSign: RowLike = {
    id: "oak_wall_sign",
    blockTags: ["wall_signs"],
    placementConditions: [[{ relation: "attached", predicate: "solid" }]],
  };
  const wallTorch: RowLike = {
    id: "wall_torch",
    placementConditions: [[{ relation: "attached", predicate: "full" }]],
  };
  const bell: RowLike = {
    id: "bell",
    placementConditions: {
      "attachment=floor": [[{ relation: "below", predicate: "topFaceFull" }]],
      "attachment=ceiling": [[{ relation: "above", predicate: "bottomFaceCenter" }]],
      "attachment=single_wall": [[{ relation: "attached", predicate: "full" }]],
      "attachment=double_wall": [[{ relation: "attached", predicate: "full" }]],
    },
  };
  const lever: RowLike = {
    id: "lever",
    placementConditions: [[{ relation: "attached", predicate: "full" }]],
  };
  const torch: RowLike = {
    id: "torch",
    placementConditions: [[{ relation: "below", predicate: "topFaceCenter" }]],
  };

  // Wall-mounted forms are sides only, even though the term says "attached".
  expect(canBePlaced(wallSign, "canBePlacedAbove", "stone", lookup)).toBe(false);
  expect(canBePlaced(wallSign, "canBePlacedBelow", "hopper", lookup)).toBe(false);
  expect(canBePlaced(wallSign, "canBePlacedSide", "stone", lookup)).toBe(true);
  expect(canBePlaced(wallTorch, "canBePlacedAbove", "stone", lookup)).toBe(false);
  expect(canBePlaced(wallTorch, "canBePlacedSide", "stone", lookup)).toBe(true);

  // canAttachTo only counts attached conditions, on any face the block can attach to.
  expect(canBePlaced(lever, "canAttachTo", "stone", lookup)).toBe(true);
  expect(canBePlaced(lever, "canAttachTo", "hopper", lookup)).toBe(false);
  expect(canBePlaced(wallSign, "canAttachTo", "stone", lookup)).toBe(true);
  expect(canBePlaced(wallTorch, "canAttachTo", "stone", lookup)).toBe(true);
  expect(canBePlaced(bell, "canAttachTo", "stone", lookup)).toBe(true);
  expect(canBePlaced(torch, "canAttachTo", "stone", lookup)).toBe(false);

  // A conditional block uses only the states whose attachment matches the direction.
  expect(canBePlaced(bell, "canBePlacedAbove", "stone", lookup)).toBe(true);
  expect(canBePlaced(bell, "canBePlacedAbove", "hopper", lookup)).toBe(false);
  expect(canBePlaced(bell, "canBePlacedAbove", "wall_only", lookup)).toBe(false);
  expect(canBePlaced(bell, "canBePlacedBelow", "hopper", lookup)).toBe(true);
  expect(canBePlaced(bell, "canBePlacedSide", "stone", lookup)).toBe(true);
});

const placedSupporters: Record<string, RowLike> = {
  stone: { id: "stone", topFaceCenter: true, bottomFaceCenter: true, sideFaceFull: true },
  fence: { id: "fence", topFaceCenter: false, bottomFaceCenter: false, sideFaceFull: false },
};

const placedRows: RowLike[] = [
  { id: "torch", placementConditions: [[{ relation: "below", predicate: "topFaceCenter" }]] },
  { id: "lantern", placementConditions: [[{ relation: "above", predicate: "bottomFaceCenter" }]] },
  { id: "lever", placementConditions: [[{ relation: "attached", predicate: "sideFaceFull" }]] },
  { id: "cactus", placementConditions: [[{ relation: "below", predicate: "self" }]] },
];

function runPlaced(query: string): RowLike[] {
  const result = parse(query);
  expect(result.error, result.error?.message ?? "").toBe(null);
  return placedRows.filter(row => evaluateQuery(result.ast!, row, { lookupBlock: id => placedSupporters[id] }));
}

test("support terms require a block id", () => {
  expect(parse("supportsAbove").error?.message ?? "").toMatch(/Expected a block id/);
  expect(parse("supportsAbove = torch").error?.message ?? "").toMatch(/Expected a block id/);
});

test("support terms reject unknown blocks when a block lookup is provided", () => {
  const options = { hasBlock: (id: string) => id in supportTargets };
  expect(parseQuery("supportsAbove torch", fields, options).error).toBe(null);
  expect(parseQuery("supportsAbove asdf", fields, options).error?.message ?? "").toMatch(/Unknown block 'asdf'/);
});
