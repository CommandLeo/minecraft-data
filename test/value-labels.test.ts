import { expect, test } from "vitest";

import { setLocale } from "#i18n/core.ts";
import { loadDefinition } from "#i18n/locales.ts";
import { valueMatchTexts } from "#lib/query/support.ts";
import { propertyValueLabel } from "#lib/value-labels.ts";

test("translated enum values keep their labels", () => {
  expect(propertyValueLabel("rarity", "rare")).toBe("Rare");
  expect(propertyValueLabel("rarity", "epic")).toBe("Epic");
});

test("id-like values are title-cased with underscores as spaces", () => {
  expect(propertyValueLabel("soundType", "wet_grass")).toBe("Wet Grass");
  expect(propertyValueLabel("mobCategory", "underground_water_creature")).toBe("Underground Water Creature");
  expect(propertyValueLabel("sulfurCubeArchetype", "slow_bouncy")).toBe("Slow Bouncy");
  expect(propertyValueLabel("pathType", "drop_down")).toBe("Drop Down");
  expect(propertyValueLabel("contactDamageType", "in_fire")).toBe("In Fire");
  expect(propertyValueLabel("redstoneReaction", "block_entity")).toBe("Block Entity");
  expect(propertyValueLabel("mobCategory", "WATER_AMBIENT")).toBe("Water Ambient");
  expect(propertyValueLabel("instrument", "iron_xylophone")).toBe("Iron Xylophone");
  expect(propertyValueLabel("pushReaction", "immoveable")).toBe("Immoveable");
  expect(propertyValueLabel("pushReaction", "push_pull")).toBe("Push Pull");
});

test("map colors strip the color prefix", () => {
  expect(propertyValueLabel("mapColor", "color_light_gray")).toBe("Light Gray");
  expect(propertyValueLabel("mapColor", "terracotta_light_gray")).toBe("Terracotta Light Gray");
  expect(propertyValueLabel("mapColor", "stone")).toBe("Stone");
});

test("irregular ids use explicit labels", () => {
  expect(propertyValueLabel("instrument", "basedrum")).toBe("Bass Drum");
});

test("literal string values are humanized", () => {
  expect(propertyValueLabel("collisionSide", "locational")).toBe("Locational");
  expect(propertyValueLabel("outerCollisionSide", "locational")).toBe("Locational");
  expect(propertyValueLabel("redirectsRedstoneDust", "directional")).toBe("Directional");
});

test("other fields stay raw", () => {
  expect(propertyValueLabel("preferredToolType", "pickaxe")).toBe(undefined);
  expect(propertyValueLabel("id", "stone")).toBe(undefined);
  expect(propertyValueLabel("name", "Stone")).toBe(undefined);
});

test("value labels follow the active locale and queries accept them", async () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null, setItem: () => {} },
  });
  try {
    expect(await setLocale("zh-CN")).toBe(true);
    const zh = await loadDefinition("zh-CN");
    const zhLabel = (field: string, value: string): string => {
      const text = zh.values?.[field]?.[value] ?? "";
      expect(text).not.toBe("");
      return text;
    };
    expect(propertyValueLabel("mapColor", "color_light_gray")).toBe(zhLabel("mapColor", "color_light_gray"));
    expect(propertyValueLabel("instrument", "basedrum")).toBe(zhLabel("instrument", "basedrum"));
    expect(propertyValueLabel("soundType", "wet_grass")).toBe(zhLabel("soundType", "wet_grass"));
    expect(propertyValueLabel("rarity", "rare")).toBe(zhLabel("rarity", "rare"));
    expect(propertyValueLabel("sticky", "partial")).toBe(zhLabel("sticky", "partial"));
    expect(propertyValueLabel("collisionSide", "locational")).toBe(zhLabel("*", "locational"));
    expect(propertyValueLabel("outerCollisionSide", "locational")).toBe(zhLabel("*", "locational"));
    expect(propertyValueLabel("soundType", "fire")).toBe(zhLabel("*", "fire"));
    expect(propertyValueLabel("pushReaction", "immoveable")).toBe(zhLabel("pushReaction", "immoveable"));
    expect(propertyValueLabel("redirectsRedstoneDust", "directional")).toBe(
      zhLabel("redirectsRedstoneDust", "directional"),
    );
    expect(propertyValueLabel("mapColor", "color_light_gray")).not.toBe("Light Gray");
    expect(propertyValueLabel("name", "Fire")).toBe(undefined);
    expect(propertyValueLabel("id", "fire")).toBe(undefined);
    expect(valueMatchTexts("mapColor", "color_light_gray")).toContain(zhLabel("mapColor", "color_light_gray"));
    expect(propertyValueLabel("soundType", "future_block")).toBe("Future Block");
  } finally {
    await setLocale("en");
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
