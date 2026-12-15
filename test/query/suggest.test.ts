import { expect, test } from "vitest";

import type { Dataset, FieldInfo, Row } from "#lib/data-types.ts";
import {
  appendSnippetAt,
  applySuggestion,
  insertSuggestionAt,
  SuggestionEngine,
  suggestionSpan,
} from "#lib/query/suggest.ts";

const fields: FieldInfo[] = [
  { key: "id", label: "ID", group: "Identity", kind: "string", nullable: false },
  { key: "name", label: "Name", group: "Identity", kind: "string", nullable: false, defaultOrder: 0 },
  {
    key: "destroyTime",
    label: "Destroy time",
    group: "Physics",
    kind: "number",
    nullable: false,
    defaultOrder: 1,
  },
  { key: "liquid", label: "Liquid", group: "Behaviour", kind: "boolean", nullable: false },
  { key: "soundType", label: "Sound type", group: "Interaction", kind: "string", nullable: false },
  { key: "blockTags", label: "Block tags", group: "Tools & tags", kind: "array", nullable: false },
  { key: "toolTierRequired", label: "Tool tier required", group: "Tools & tags", kind: "string", nullable: true },
  { key: "conductsRedstone", label: "Conducts redstone", group: "Redstone", kind: "boolean", nullable: false },
];

const rows: Row[] = [
  {
    id: "stone",
    name: "Stone",
    destroyTime: 1.5,
    liquid: false,
    soundType: "stone",
    blockTags: ["mineable/pickaxe"],
  },
  {
    id: "planks",
    name: "Oak Planks",
    destroyTime: 2,
    liquid: false,
    soundType: "wood",
    blockTags: ["mineable/axe", "planks"],
  },
  {
    id: "water",
    name: "Water",
    destroyTime: 100,
    liquid: true,
    soundType: "stone",
    blockTags: ["mineable/shovel"],
  },
];

const dataset: Dataset = {
  name: "blocks",
  version: "26.3",
  rows,
  fields,
  facets: new Map(),
  mapColors: {},
  emojis: {},
  tagBlocks: new Map(),
};

const engine = new SuggestionEngine(dataset);
const itemEngine = new SuggestionEngine({ ...dataset, name: "items" });

function suggest(query: string, recent: string[] = []) {
  return engine.suggest({ query, cursor: query.length, recent });
}

function groups(query: string): string[] {
  return [...new Set(suggest(query).map(item => item.group))];
}

function labels(query: string): string[] {
  return suggest(query).map(item => item.label);
}

test("support terms are only suggested for block data", () => {
  expect(suggest("").some(item => item.kind === "term")).toBeTruthy();
  expect(itemEngine.suggest({ query: "", cursor: 0, recent: [] }).some(item => item.kind === "term")).toBeFalsy();
  const afterValue = "soundType = stone ";
  expect(
    itemEngine.suggest({ query: afterValue, cursor: afterValue.length, recent: [] }).some(item => item.kind === "term"),
  ).toBeFalsy();
});

test("field suggestions tolerate typos", () => {
  const suggestions = suggest("destoryTime");
  expect(suggestions.some(item => item.label === "Destroy time")).toBeTruthy();
  expect(engine.fieldSuggestion("destoryTime")).toBe("Destroy time");
});

test("field suggestions only match from the start of a word", () => {
  expect(!suggest("stone").some(item => item.label === "Conducts redstone")).toBeTruthy();
  expect(suggest("redstone").some(item => item.label === "Conducts redstone")).toBeTruthy();
  expect(engine.fieldSuggestion("stone")).toBe(null);
});

test("operators follow a property", () => {
  const suggestions = suggest("destroyTime ");
  expect(suggestions.some(item => item.label === ">")).toBeTruthy();
  expect(suggestions.some(item => item.label === "IN") === false).toBeTruthy();
});

test("values follow an operator", () => {
  const suggestions = suggest("soundType = w");
  expect(
    suggestions
      .filter(item => item.kind === "value")
      .map(item => item.label)
      .toSorted(),
  ).toEqual(["Wood"]);
  expect(suggest(`soundType = `).some(item => item.label === "Wood")).toBeTruthy();
});

test("value suggestions find raw ids as well as display labels", () => {
  const mapFields: FieldInfo[] = [
    ...fields,
    { key: "mapColor", label: "Map color", group: "Visual", kind: "string", nullable: false },
  ];
  const mapEngine = new SuggestionEngine({
    ...dataset,
    fields: mapFields,
    rows: [
      {
        id: "stone",
        name: "Stone",
        destroyTime: 1.5,
        liquid: false,
        soundType: "stone",
        blockTags: [],
        mapColor: "color_light_gray",
      },
    ],
  });
  const query = "mapColor = color_light";
  const suggestions = mapEngine.suggest({ query, cursor: query.length, recent: [] });
  expect(
    suggestions.some(
      item => item.kind === "value" && item.label === "Light Gray" && item.insertText === "color_light_gray ",
    ),
  ).toBe(true);
});

test("every property value is suggested, not only the first eight", () => {
  const manyRows: Row[] = Array.from({ length: 12 }, (_, index) => ({
    id: `block_${index}`,
    name: `Block ${String(index).padStart(2, "0")}`,
    destroyTime: index,
    liquid: false,
    soundType: "stone",
    blockTags: [],
  }));
  const manyEngine = new SuggestionEngine({ ...dataset, rows: manyRows });
  const values = manyEngine.suggest({ query: "name = ", cursor: 7, recent: [] });
  expect(values).toHaveLength(12);
  expect(values[0]?.groupTotal).toBe(12);
});

test("every block is suggested for a support term, not only the first eight", () => {
  const manyRows: Row[] = Array.from({ length: 12 }, (_, index) => ({
    id: `block_${index}`,
    name: `Block ${String(index).padStart(2, "0")}`,
  }));
  const manyEngine = new SuggestionEngine({ ...dataset, rows: manyRows });
  const suggestions = manyEngine.suggest({ query: "supportsAbove ", cursor: 14, recent: [] });
  expect(suggestions).toHaveLength(12);
  expect(suggestions[0]?.groupTotal).toBe(12);
});

test("boolean values are suggested", () => {
  expect(
    suggest("liquid = ")
      .filter(item => item.kind === "value")
      .map(item => item.label)
      .toSorted(),
  ).toEqual(["No", "Yes"]);
});

test("boolean literals are suggested while they are typed", () => {
  expect(
    suggest("liquid = tr")
      .filter(item => item.kind === "value")
      .map(item => item.label),
  ).toEqual(["true"]);
  expect(suggest("liquid != f").some(item => item.label === "false" && item.insertText === "false ")).toBeTruthy();
});

test("number values and null are suggested", () => {
  const numbers = suggest("destroyTime = ")
    .filter(item => item.kind === "value")
    .map(item => item.label);
  expect(numbers.includes("1.5")).toBeTruthy();
  expect(suggest("toolTierRequired = ").some(item => item.label === "null")).toBeTruthy();
});

test("tag values are suggested inside IN lists", () => {
  const suggestions = suggest("blockTags IN [");
  expect(suggestions.some(item => item.label === "mineable/axe")).toBeTruthy();
  expect(suggestions.some(item => item.insertText === "mineable/axe ")).toBeTruthy();
});

test("logic follows a complete comparison", () => {
  const suggestions = suggest("destroyTime > 1 ");
  expect(suggestions.some(item => item.label === "AND")).toBeTruthy();
  expect(suggestions.some(item => item.label === "OR")).toBeTruthy();
});

test("recent searches appear for an empty query", () => {
  const suggestions = suggest("", ["liquid = true"]);
  expect(suggestions[0]?.group).toBe("Recent");
  expect(suggestions[0]?.insertText).toBe("liquid = true");
});

test("suggestion insertion replaces the current token", () => {
  const query = "soundType = w";
  const span = suggestionSpan(query, query.length);
  expect(span).toEqual({ start: 12, end: 13 });
  expect(applySuggestion(query, span, '"wood" ')).toBe('soundType = "wood" ');
});

test("suggestion insertion at a token start leaves the token alone", () => {
  const query = "waterloggable=true";
  expect(suggestionSpan(query, 0)).toEqual({ start: 0, end: 0 });
  expect(insertSuggestionAt(query, 0, { kind: "keyword", insertText: "AND " })).toEqual({
    query: "AND waterloggable=true",
    cursor: 4,
  });
  expect(insertSuggestionAt(query, 0, { kind: "field", insertText: "liquid " })).toEqual({
    query: "liquid waterloggable=true",
    cursor: 7,
  });
});

test("suggestion insertion does not replace operators or brackets", () => {
  expect(suggestionSpan("soundType =", 11)).toEqual({ start: 11, end: 11 });
  expect(suggestionSpan("liquid IN [", 11)).toEqual({ start: 11, end: 11 });
  expect(insertSuggestionAt("soundType =", 11, { kind: "value", insertText: "wood " }).query).toBe("soundType =wood ");
});

test("empty queries suggest properties", () => {
  const suggestions = suggest("");
  expect(suggestions.some(item => item.group === "Properties")).toBeTruthy();
});

test("group totals count entries before the per-group limit", () => {
  const suggestions = suggest("", ["one", "two", "three", "four", "five"]);
  const properties = suggestions.filter(item => item.group === "Properties");
  expect(properties.length).toBe(Math.min(8, fields.length));
  expect(properties[0]?.groupTotal).toBe(fields.length);
  expect(suggestions.find(item => item.group === "Recent")?.groupTotal).toBe(5);
});

test("logical operators are not suggested again right after one", () => {
  const suggestionLabels = labels("destroyTime > 1 AND ");
  expect(suggestionLabels[0]).toBe("Name");
  expect(suggestionLabels.includes("AND")).toBe(false);
  expect(suggestionLabels.includes("OR")).toBe(false);
  expect(suggestionLabels.includes("IN")).toBe(false);
  expect(suggestionLabels.includes("NOT")).toBe(true);
});

test("logic and properties are listed before support terms", () => {
  expect(groups("")).toEqual(["Properties", "Support"]);
  expect(groups("destroyTime > 1 s")).toEqual(["Properties", "Support"]);
  expect(groups("liquid = true ")[0]).toBe("Logic");
});

test("suggestion insertion preserves the rest of the query and places the cursor", () => {
  const inserted = insertSuggestionAt("destroyTime > 1 AND liqu", 23, { kind: "field", insertText: "liquid " });
  expect(inserted.query).toBe("destroyTime > 1 AND liquid ");
  expect(inserted.cursor).toBe(27);

  const whole = insertSuggestionAt("old query", 9, { kind: "recent", insertText: "lightEmission > 0" });
  expect(whole.query).toBe("lightEmission > 0");
  expect(whole.cursor).toBe(17);
});

test("snippet append adds a separator only when needed", () => {
  expect(appendSnippetAt("", "liquid ")).toEqual({ query: "liquid ", cursor: 7 });
  expect(appendSnippetAt("destroyTime > 1", "AND liquid")).toEqual({
    query: "destroyTime > 1 AND liquid",
    cursor: 26,
  });
  expect(appendSnippetAt("destroyTime > 1 ", "AND")).toEqual({
    query: "destroyTime > 1 AND",
    cursor: 19,
  });
});

test("support terms and their block ids are suggested", () => {
  expect(suggest("sup").some(item => item.label === "supportsAbove" && item.kind === "term")).toBeTruthy();
  expect(suggest("canBe").some(item => item.label === "canBePlacedAbove" && item.kind === "term")).toBeTruthy();
  expect(suggest("canAttach").some(item => item.label === "canAttachTo" && item.kind === "term")).toBeTruthy();
  expect(suggest("supportsAbove ").some(item => item.label === "stone")).toBeTruthy();
  expect(suggest("supportsAbove sto").some(item => item.label === "stone")).toBeTruthy();
  expect(suggest("supportsAbove ").some(item => item.group === "Blocks")).toBeTruthy();
});

test("support terms are suggested alongside properties once the query has text", () => {
  const terms = [
    "supportsAbove",
    "supportsBelow",
    "supportsSide",
    "canBePlacedAbove",
    "canBePlacedBelow",
    "canBePlacedSide",
    "canAttachTo",
  ];
  expect(labels("")).toEqual(expect.arrayContaining(terms));
  expect(labels("supportsAbove torch ")).toEqual(expect.arrayContaining(terms));
  expect(labels("supportsAbove torch AND ")).toEqual(expect.arrayContaining(terms));
});

test("range values are not suggested as operands", () => {
  const rangeFields: FieldInfo[] = [
    { key: "health", label: "Health", group: "Combat", kind: "number", range: true, nullable: true },
  ];
  const rangeEngine = new SuggestionEngine({
    name: "entities",
    version: "26.3",
    rows: [
      { id: "horse", name: "Horse", health: [[15, 30]] },
      { id: "allay", name: "Allay", health: 20 },
    ],
    fields: rangeFields,
    facets: new Map(),
    mapColors: {},
    emojis: {},
    tagBlocks: new Map(),
  });

  const suggestions = rangeEngine.suggest({ query: "health = ", cursor: 9, recent: [] });
  expect(suggestions.some(item => item.label === "15–30")).toBe(false);
  expect(suggestions.some(item => item.label === "20")).toBe(true);
  expect(rangeEngine.suggest({ query: "health ", cursor: 7, recent: [] }).some(item => item.label === "IN")).toBe(true);
});
