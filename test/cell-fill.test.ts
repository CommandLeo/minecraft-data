import { expect, test } from "vitest";

import { cellFillClass, valueBadge } from "#lib/cell-fill.ts";

test("colored badge values fill the whole cell with the same tone", () => {
  expect(cellFillClass(true, "solid")).toBe("cell-fill-true");
  expect(cellFillClass(false, "solid")).toBe("cell-fill-false");
  expect(cellFillClass("rare", "rarity")).toBe("cell-fill-rarity-rare");
  expect(cellFillClass("partial", "sticky")).toBe("cell-fill-partial");
});

test("partial states render as a warning badge", () => {
  expect(valueBadge("partial", "sticky")).toEqual({
    className: "cell-bool",
    dataValue: "partial",
    label: "Partial",
    fill: "partial",
  });
});

test("rarity values use translated labels with a humanized fallback", () => {
  expect(valueBadge("rare", "rarity")?.label).toBe("Rare");
  expect(valueBadge("uncommon", "rarity")?.label).toBe("Uncommon");
  expect(valueBadge("unknown-tier", "rarity")?.label).toBe("Unknown-tier");
});

test("plain values have no badge and no fill", () => {
  expect(valueBadge("partial", "soundType")).toBeNull();
  expect(valueBadge("rare", "soundType")).toBeNull();
  expect(cellFillClass("rare", "soundType")).toBe("");
});
