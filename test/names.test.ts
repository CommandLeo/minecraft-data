import { expect, test } from "vitest";

import type { Dataset, Facet } from "#lib/data-types.ts";
import { localizeNameFacet, localizedName, type NameMaps } from "#lib/names.ts";
import { SuggestionEngine } from "#lib/query/suggest.ts";

const names: NameMaps = {
  blocks: { stone: "石头", black_banner: "黑色旗帜" },
  items: { apple: "苹果" },
  entities: { creeper: "苦力怕" },
};

test("block names use direct translations and wall-banner fallback", () => {
  expect(localizedName("blocks", "stone", names, "Stone")).toBe("石头");
  expect(localizedName("blocks", "black_wall_banner", names, "Black Wall Banner")).toBe("黑色旗帜");
  expect(localizedName("blocks", "unknown", names, "Unknown")).toBe("Unknown");
});

test("item names fall back to block names for block items", () => {
  expect(localizedName("items", "apple", names, "Apple")).toBe("苹果");
  expect(localizedName("items", "stone", names, "Stone")).toBe("石头");
  expect(localizedName("items", "missing", names, "Missing")).toBe("Missing");
});

test("entity names use entity translations", () => {
  expect(localizedName("entities", "creeper", names, "Creeper")).toBe("苦力怕");
  expect(localizedName("entities", "zombie", names, "Zombie")).toBe("Zombie");
});

test("no name maps keeps the canonical English name", () => {
  expect(localizedName("blocks", "stone", null, "Stone")).toBe("Stone");
  expect(localizedName("items", "apple", undefined, "Apple")).toBe("Apple");
});

test("name facet labels are localized while keys and raw values stay canonical", () => {
  const dataset: Dataset = {
    name: "blocks",
    version: "26.4",
    rows: [
      { id: "stone", name: "Stone" },
      { id: "black_wall_banner", name: "Black Wall Banner" },
    ],
    fields: [],
    facets: new Map(),
    mapColors: {},
    emojis: {},
    tagBlocks: new Map(),
  };
  const facet: Facet = {
    values: [
      { key: "s:Stone", value: "Stone", label: "Stone", count: 1 },
      { key: "s:Black Wall Banner", value: "Black Wall Banner", label: "Black Wall Banner", count: 1 },
    ],
  };

  const localized = localizeNameFacet(dataset, facet, names);
  expect(localized.values.map(value => [value.key, value.value, value.label])).toEqual([
    ["s:Stone", "Stone", "石头"],
    ["s:Black Wall Banner", "Black Wall Banner", "黑色旗帜"],
  ]);
  expect(localizeNameFacet(dataset, facet, null)).toBe(facet);
});

test("block suggestions search localized names and keep the id as the inserted value", () => {
  const dataset: Dataset = {
    name: "blocks",
    version: "26.4",
    rows: [{ id: "stone", name: "Stone" }],
    fields: [{ key: "name", label: "Name", group: "Identity", kind: "string", nullable: false }],
    facets: new Map(),
    mapColors: {},
    emojis: {},
    tagBlocks: new Map(),
  };
  const engine = new SuggestionEngine(dataset, names);
  const query = "supportsAbove 石";
  const suggestion = engine.suggest({ query, cursor: query.length, recent: [] }).find(item => item.kind === "value");
  expect(suggestion?.detail).toBe("石头");
  expect(suggestion?.insertText).toBe("stone ");
});
