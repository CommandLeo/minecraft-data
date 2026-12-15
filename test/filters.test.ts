import { expect, test } from "vitest";

import type { Dataset, FieldInfo, Row } from "#lib/data-types.ts";
import { buildFacet, BLANK_KEY, getFacet, hasSelectedFacet } from "#lib/facets.ts";
import {
  appendShownFields,
  compileFilters,
  decodeColumns,
  decodeFilters,
  defaultVisibility,
  encodeColumns,
  encodeFilters,
  filterSummary,
  matchesCompiledFilters,
  orderedFields,
  queryFieldKeys,
} from "#lib/filters.ts";
import { parseQuery } from "#lib/query/parse.ts";

const fields: FieldInfo[] = [
  { key: "name", label: "Name", group: "Identity", kind: "string", nullable: false },
  { key: "liquid", label: "Liquid", group: "Physics", kind: "boolean", nullable: false, defaultOrder: 0 },
  { key: "tags", label: "Tags", group: "Tags", kind: "array", nullable: false },
  { key: "mapColor", label: "Map color", group: "Visual", kind: "mixed", nullable: false },
  { key: "tier", label: "Tier", group: "Tools", kind: "string", nullable: true },
];

const rows: Row[] = [
  { id: "stone", name: "Stone", liquid: false, tags: ["pickaxe"], mapColor: "stone", tier: "stone" },
  { id: "water", name: "Water", liquid: true, tags: ["shovel"], mapColor: "water" },
  { id: "candle", name: "Candle", liquid: false, tags: [], mapColor: { "lit=true": "orange", "lit=false": "stone" } },
];

const dataset: Dataset = {
  name: "blocks",
  version: "test",
  rows,
  fields,
  facets: new Map(),
  mapColors: {},
  emojis: {},
  tagBlocks: new Map(),
};
const fieldMap = new Map(fields.map(field => [field.key, field]));

function apply(filters: Parameters<typeof compileFilters>[0]) {
  return rows.filter(row => matchesCompiledFilters(row, compileFilters(filters, fieldMap)));
}

test("facets include every value and a blank entry", () => {
  const liquid = buildFacet(rows, fields[1]!);
  expect(liquid.values.map(value => value.label)).toEqual(["No", "Yes"]);

  const tags = buildFacet(rows, fields[2]!);
  expect(tags.values.some(value => value.label === "pickaxe")).toBeTruthy();
  expect(tags.values.some(value => value.label === "(Blanks)" && value.key === BLANK_KEY)).toBeTruthy();
});

test("facets are cached per dataset", () => {
  const facet = getFacet(dataset, fields[1]!);
  expect(getFacet(dataset, fields[1]!)).toBe(facet);
});

test("large numeric facet labels keep the raw digits", () => {
  const field: FieldInfo = { key: "xpDrop", label: "XP drop", group: "Drops", kind: "number", nullable: false };
  const facet = buildFacet([{ id: "blaze", xpDrop: 12000 }], field);
  expect(facet.values.map(value => value.label)).toEqual(["12000"]);
});

test("facet labels use translation keys for enum-like values", () => {
  const field: FieldInfo = { key: "rarity", label: "Rarity", group: "Basics", kind: "string", nullable: false };
  const facet = buildFacet(
    [
      { id: "a", rarity: "rare" },
      { id: "b", rarity: "common" },
    ],
    field,
  );
  expect(facet.values.map(value => value.label)).toEqual(["Common", "Rare"]);
});

test("undefined filter means all values are checked", () => {
  expect(apply({}).length).toBe(3);
});

test("no selected values is active and matches nothing", () => {
  expect(apply({ liquid: { type: "values", selected: [] } }).length).toBe(0);
});

test("boolean values filter", () => {
  expect(apply({ liquid: { type: "values", selected: ["b:true"] } }).map(row => row.id)).toEqual(["water"]);
});

test("array values filter by element membership", () => {
  expect(apply({ tags: { type: "values", selected: ["s:pickaxe"] } }).map(row => row.id)).toEqual(["stone"]);
});

test("blank values filter missing and empty arrays", () => {
  expect(apply({ tags: { type: "values", selected: [BLANK_KEY] } }).map(row => row.id)).toEqual(["candle"]);
  expect(apply({ tier: { type: "values", selected: [BLANK_KEY] } }).map(row => row.id)).toEqual(["water", "candle"]);
});

test("id-like facet labels are title-cased", () => {
  const field: FieldInfo = {
    key: "mobCategory",
    label: "Mob category",
    group: "Identity",
    kind: "string",
    nullable: false,
  };
  const facet = buildFacet([{ id: "squid", mobCategory: "water_ambient" }], field);
  expect(facet.values.map(value => value.label)).toEqual(["Water Ambient"]);
});

test("conditional object facets use their final values", () => {
  const mapColor = buildFacet(rows, fields[3]!);
  expect(mapColor.values.map(value => value.label)).toEqual(["Orange", "Stone", "Water"]);
  expect(mapColor.values.find(value => value.label === "Stone")?.count).toBe(2);
});

test("conditional object filters match any final value", () => {
  expect(apply({ mapColor: { type: "values", selected: ["s:orange"] } }).map(row => row.id)).toEqual(["candle"]);
  expect(apply({ mapColor: { type: "values", selected: ["s:stone"] } }).map(row => row.id)).toEqual([
    "stone",
    "candle",
  ]);
});

test("conditional branches can be checked against selected facets", () => {
  const selected = new Set(["s:water"]);
  expect(hasSelectedFacet({ "type=bottom": "water", "type=top": "stone" }, selected)).toBe(true);
  expect(hasSelectedFacet("stone", selected)).toBe(false);
  expect(hasSelectedFacet("stone", undefined)).toBe(true);
});

test("multiple filters are combined with AND", () => {
  expect(
    apply({
      liquid: { type: "values", selected: ["b:false"] },
      tags: { type: "values", selected: ["s:pickaxe"] },
    }).map(row => row.id),
  ).toEqual(["stone"]);
});

test("filters round-trip through the URL", () => {
  const filters = {
    liquid: { type: "values" as const, selected: ["b:true"] },
    tags: { type: "values" as const, selected: ["s:pickaxe", "s:shovel"] },
  };
  const encoded = encodeFilters(filters);
  expect(encoded).not.toBe(undefined);
  expect(decodeFilters(fields, encoded)).toEqual(filters);

  expect(encodeFilters({})).toBe(undefined);
  expect(decodeFilters(fields, undefined)).toEqual({});
  expect(decodeFilters(fields, "{not json")).toEqual({});
});

test("URL filters drop unknown fields and non-string values", () => {
  const decoded = decodeFilters(
    fields,
    JSON.stringify({ liquid: ["b:true", 1, null], missing: ["x"], tags: "not-an-array" }),
  );
  expect(decoded).toEqual({ liquid: { type: "values", selected: ["b:true"] } });
});

test("filter summaries describe the selection", () => {
  expect(filterSummary({ type: "values", selected: [] })).toBe("None");
  expect(filterSummary({ type: "values", selected: ["a", "b"] })).toBe("2 selected");
});

test("column ordering appends fields missing from the saved order", () => {
  expect(orderedFields(fields, ["liquid", "name"]).map(field => field.key)).toEqual([
    "liquid",
    "name",
    "tags",
    "mapColor",
    "tier",
  ]);
});

test("newly shown columns move to the end of the order", () => {
  const visible = { name: true, liquid: true, tags: false, mapColor: true, tier: false };
  const order = ["name", "tags", "liquid", "mapColor", "tier"];
  expect(appendShownFields(fields, order, visible, { ...visible, tags: true })).toEqual([
    "name",
    "liquid",
    "mapColor",
    "tier",
    "tags",
  ]);
  expect(appendShownFields(fields, order, visible, visible)).toBe(order);
});

test("default columns follow defaultOrder instead of declaration order", () => {
  const ordered: FieldInfo[] = [
    { key: "name", label: "Name", group: "Identity", kind: "string", nullable: false },
    { key: "later", label: "Later", group: "Other", kind: "string", nullable: false, defaultOrder: 2 },
    { key: "first", label: "First", group: "Other", kind: "string", nullable: false, defaultOrder: 1 },
  ];
  expect(decodeColumns(ordered, undefined).order).toEqual(["name", "first", "later"]);
});

test("the default column selection is not written to the URL", () => {
  expect(
    encodeColumns(
      fields,
      defaultVisibility(fields),
      fields.map(field => field.key),
    ),
  ).toBeUndefined();
});

test("column selection round-trips visibility and order", () => {
  const visibility = { ...defaultVisibility(fields), tier: true };
  const encoded = encodeColumns(fields, visibility, ["tier", "name", "liquid", "tags", "mapColor"]);
  expect(encoded).toBe("tier name liquid");

  const decoded = decodeColumns(fields, encoded);
  expect(decoded.order).toEqual(["tier", "name", "liquid", "tags", "mapColor"]);
  expect(decoded.visibility).toEqual({ name: true, liquid: true, tags: false, mapColor: false, tier: true });
});

test("unknown and duplicate column keys are dropped", () => {
  const decoded = decodeColumns(fields, "liquid bogus liquid name");
  expect(decoded.order).toEqual(["liquid", "name", "tags", "mapColor", "tier"]);
  expect(decoded.visibility.liquid).toBe(true);
  expect(decoded.visibility.tags).toBe(false);
});

test("missing or empty column selection falls back to the defaults", () => {
  const defaults = decodeColumns(fields, undefined);
  expect(defaults.order).toEqual(["name", "liquid", "tags", "mapColor", "tier"]);
  expect(defaults.visibility).toEqual({ name: true, liquid: true, tags: false, mapColor: false, tier: false });
  expect(decodeColumns(fields, "").order).toEqual(defaults.order);
});

test("the name column stays visible when the URL omits it", () => {
  const decoded = decodeColumns(fields, "tags");
  expect(decoded.visibility.name).toBe(true);
  expect(decoded.order).toEqual(["name", "tags", "liquid", "mapColor", "tier"]);
});

test("query fields follow first mention", () => {
  const ast = parseQuery("liquid = true and (tier ~ stone or name = Stone) or tier = wood", fields).ast;
  expect(queryFieldKeys(ast)).toEqual(["liquid", "tier", "name"]);
});

test("query fields ignore text, support terms and empty queries", () => {
  expect(queryFieldKeys(null)).toEqual([]);
  expect(queryFieldKeys(parseQuery("Stone", fields).ast)).toEqual([]);
  expect(queryFieldKeys(parseQuery("supportsAbove stone", fields, { hasBlock: () => true }).ast)).toEqual([]);
  expect(queryFieldKeys(parseQuery("tier IN [stone, wood]", fields).ast)).toEqual(["tier"]);
});

test("auto columns are the name plus the fields the query mentions", () => {
  const ast = parseQuery("liquid = true and mapColor ~ stone", fields).ast;
  const decoded = decodeColumns(fields, ["name", ...queryFieldKeys(ast)].join(" "));
  expect(decoded.order).toEqual(["name", "liquid", "mapColor", "tags", "tier"]);
  expect(decoded.visibility).toEqual({ name: true, liquid: true, tags: false, mapColor: true, tier: false });
  expect(decodeColumns(fields, "name").order).toEqual(["name", "liquid", "tags", "mapColor", "tier"]);
});

test("a range is one filter value labelled as an interval", () => {
  const rangeField: FieldInfo = {
    key: "health",
    label: "Health",
    group: "Combat",
    kind: "number",
    range: true,
    nullable: true,
  };
  const rangeRows: Row[] = [
    { id: "horse", name: "Horse", health: [[15, 30]] },
    { id: "allay", name: "Allay", health: 20 },
  ];
  const rangeMap = new Map([["health", rangeField]]);

  const facet = buildFacet(rangeRows, rangeField);
  expect(facet.values.map(value => value.label)).toEqual(["15–30", "20"]);
  expect(facet.values[0]?.key).toBe("r:15:30");

  const selected = facet.values[0]!.key;
  const filtered = rangeRows.filter(row =>
    matchesCompiledFilters(row, compileFilters({ health: { type: "values", selected: [selected] } }, rangeMap)),
  );
  expect(filtered.map(row => row.id)).toEqual(["horse"]);
});

test("a disjoint numeric set is one filter value", () => {
  const rangeField: FieldInfo = {
    key: "health",
    label: "Health",
    group: "Combat",
    kind: "number",
    range: true,
    nullable: true,
  };
  const rangeRows: Row[] = [{ id: "future", name: "Future", health: [20, [40, 100], 150] }];

  const facet = buildFacet(rangeRows, rangeField);
  expect(facet.values.map(value => value.label)).toEqual(["20, 40–100, 150"]);
  expect(facet.values[0]?.key).toBe("r:20:20|40:100|150:150");
});
