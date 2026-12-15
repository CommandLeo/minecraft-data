import { expect, test } from "vitest";

import { formatNumber, richMessage, setLocale, translate } from "#i18n/core.ts";
import { localizeDataset } from "#i18n/fields.ts";
import en from "#i18n/langs/en.ts";
import {
  catalogFor,
  detectLocale,
  isLocale,
  loadDefinition,
  loadLocale,
  localeLabel,
  matchLocale,
  saveLocale,
} from "#i18n/locales.ts";
import type { LocaleDefinition } from "#i18n/types.ts";
import type { Dataset } from "#lib/data-types.ts";

test("messages interpolate named parameters", () => {
  expect(translate(en.messages, "page.fact.rows", { count: 3, entry: "blocks" }, "en")).toBe("3 blocks");
  expect(translate(en.messages, "page.fact.rows", { count: 1311, entry: "blocks" }, "en")).toBe("1,311 blocks");
  expect(translate(en.messages, "table.header.drag", { field: "Destroy time" }, "en")).toBe(
    "Drag to reorder Destroy time",
  );
});

test("messages pick a plural form from count", () => {
  expect(translate(en.messages, "page.fact.properties", { count: 1 }, "en")).toBe("1 property");
  expect(translate(en.messages, "page.fact.properties", { count: 0 }, "en")).toBe("0 properties");
  expect(translate(en.messages, "suggest.detail.rows", { count: 2 }, "en")).toBe("2 rows");
  expect(translate(en.messages, "suggest.detail.rows", { count: 1200 }, "en")).toBe("1,200 rows");
  expect(translate(en.messages, "family.showAll", { count: 1, label: "Wool" }, "en")).toBe("Show all 1 Wool member");
  expect(translate(en.messages, "tag.aria", { count: 1, tag: "#logs" }, "en")).toBe("Tag #logs, 1 block");
});

test("rich messages are token arrays, not markup strings", () => {
  const message = richMessage("help.copy.values");
  expect(message.some(token => typeof token === "object" && token.code === "~")).toBe(true);
  expect(message.some(token => typeof token === "string" && token.includes("checks containment"))).toBe(true);
  expect(message.every(token => typeof token === "string" || "code" in token)).toBe(true);
});

test("missing translations fall back to English", () => {
  const partial = { "app.brand": "Minecraft-Daten" };
  expect(translate(partial, "app.brand", undefined, "de")).toBe("Minecraft-Daten");
  expect(translate(partial, "query.hint", undefined, "de")).toBe("Type a name or an expression.");
});

test("the browser locale matches a full tag or its language", () => {
  expect(matchLocale(["en-GB", "en"])).toBe("en");
  expect(detectLocale(["fr-FR"])).toBe("en");
});

test("the bundled language loads without a chunk and has a picker label", async () => {
  expect(isLocale("en")).toBe(true);
  expect(isLocale("xx")).toBe(false);
  expect(localeLabel("en")).toBe("English");
  const definition = await loadDefinition("en");
  expect(definition).toBe(en);
  expect(await loadDefinition("xx")).toBe(en);
  await expect(setLocale("xx")).resolves.toBe(false);
});

test("a lazy language loads on demand, caches, and falls back per key", async () => {
  const entries = [{ locale: "xx", load: () => import("#test/fixtures/language-xx.ts") }];
  const definition = await loadDefinition("xx", entries);
  expect(definition.name).toBe("Test Language");
  expect(catalogFor("xx")["app.brand"]).toBe("Test Data");
  expect(catalogFor("xx")["query.hint"]).toBe("Type a name or an expression.");
  expect(await loadDefinition("xx", entries)).toBe(definition);
});

test("a language file that declares another locale is rejected", async () => {
  const entries = [
    {
      locale: "zz",
      load: async () => ({
        default: { ...(await import("#test/fixtures/language-xx.ts")).default, locale: "xx" },
      }),
    },
  ];
  await expect(loadDefinition("zz", entries)).rejects.toThrow(/declares xx/);
});

test("the chosen locale is persisted", () => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });

  saveLocale("en");
  expect(loadLocale()).toBe("en");
});

test("numbers follow the locale", () => {
  expect(formatNumber(1234.5, "en")).toBe("1,234.5");
  expect(formatNumber(1234.5, "de-DE")).toBe("1.234,5");
});

test("field metadata is localized in a copy and facets start fresh", () => {
  const dataset: Dataset = {
    name: "blocks",
    version: "1.0",
    rows: [],
    fields: [{ key: "destroyTime", label: "Destroy time", group: "Physics", kind: "number", nullable: false }],
    facets: new Map([["destroyTime", { values: [] }]]),
    mapColors: {},
    emojis: {},
    tagBlocks: new Map(),
  };

  const localized = localizeDataset(dataset, "en");
  expect(localized).not.toBe(dataset);
  expect(localized.fields[0]?.group).toBe("Physics");
  expect(localized.fields[0]?.label).toBe("Destroy time");
  expect(localized.facets.size).toBe(0);
  expect(localized.rows).toBe(dataset.rows);
  expect(dataset.facets.size).toBe(1);
});

test("field overrides from a language replace labels and descriptions", async () => {
  await loadDefinition("xx", [{ locale: "xx", load: () => import("#test/fixtures/language-xx.ts") }]);
  const dataset: Dataset = {
    name: "blocks",
    version: "1.0",
    rows: [],
    fields: [
      {
        key: "destroyTime",
        label: "Destroy time",
        group: "Physics",
        kind: "number",
        nullable: false,
        description: "Hardness in seconds.",
      },
    ],
    facets: new Map(),
    mapColors: {},
    emojis: {},
    tagBlocks: new Map(),
  };

  const localized = localizeDataset(dataset, "xx");
  expect(localized.fields[0]?.label).toBe("Tempo di distruzione");
  expect(localized.fields[0]?.description).toBe("Durezza in secondi; -1 significa indistruttibile.");
  expect(localized.fields[0]?.group).toBe("Physics");
});

test("field overrides only accept keys that exist in the dataset", () => {
  const valid: LocaleDefinition = { ...en, fields: { blocks: { destroyTime: { label: "Hardness" } } } };
  expect(valid.fields?.blocks?.destroyTime?.label).toBe("Hardness");

  // @ts-expect-error an unknown field key is a type error
  const invalid: LocaleDefinition = { ...en, fields: { blocks: { notAField: { label: "x" } } } };
  expect(invalid).toBeDefined();
});
