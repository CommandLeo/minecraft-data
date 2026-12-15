import { expect, test } from "vitest";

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
});

test("map colors strip the color prefix", () => {
  expect(propertyValueLabel("mapColor", "color_light_gray")).toBe("Light Gray");
  expect(propertyValueLabel("mapColor", "terracotta_light_gray")).toBe("Terracotta Light Gray");
  expect(propertyValueLabel("mapColor", "stone")).toBe("Stone");
});

test("irregular ids use explicit labels", () => {
  expect(propertyValueLabel("instrument", "basedrum")).toBe("Bass Drum");
  expect(propertyValueLabel("instrument", "iron_xylophone")).toBe("Iron Xylophone");
  expect(propertyValueLabel("pushReaction", "immoveable")).toBe("Immovable");
  expect(propertyValueLabel("pushReaction", "push_pull")).toBe("Push Pull");
});

test("other fields stay raw", () => {
  expect(propertyValueLabel("preferredToolType", "pickaxe")).toBe(undefined);
  expect(propertyValueLabel("id", "stone")).toBe(undefined);
  expect(propertyValueLabel("name", "Stone")).toBe(undefined);
});
