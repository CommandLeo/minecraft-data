import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";

import { ArrayCells, ValueWithIcon } from "../../src/components/CellParts.tsx";
import { ValueEmojiContext } from "../../src/components/TagBlocksContext.tsx";
import type { FieldInfo } from "../../src/lib/data-types.ts";

const field: FieldInfo = {
  key: "preferredToolType",
  label: "Preferred tool",
  group: "Tools & tags",
  kind: "string",
  nullable: false,
};

const emojiSets = {
  blocks: { powder_snow: "/emojis/powder_snow.png" },
  items: { iron_pickaxe: "/emojis/iron_pickaxe.png" },
  entities: {},
};

afterEach(cleanup);

test("a decorated scalar renders its item icon before the value", () => {
  const { container } = render(
    <ValueEmojiContext.Provider value={emojiSets}>
      <ValueWithIcon value="pickaxe" fieldKey={field.key} />
    </ValueEmojiContext.Provider>,
  );

  const wrapper = container.querySelector(".cell-icon-text");
  expect(wrapper?.textContent).toBe("pickaxe");
  expect(wrapper?.querySelector("img")?.getAttribute("src")).toBe("/emojis/iron_pickaxe.png");
});

test("hazard immunity arrays render block icons per entry", () => {
  const { container } = render(
    <ValueEmojiContext.Provider value={emojiSets}>
      <ArrayCells items={["powder_snow"]} numeric={false} fieldKey="hazardImmunities" />
    </ValueEmojiContext.Provider>,
  );

  const cell = container.querySelector(".array-cell");
  expect(cell?.textContent).toBe("powder_snow");
  expect(cell?.querySelector("img")?.getAttribute("src")).toBe("/emojis/powder_snow.png");
});
