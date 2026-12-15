import { expect, test } from "vitest";

import { linkEntitySprites } from "../scripts/emojis.ts";

const bucket = [
  { id: "horse", file: "File:EntitySprite creamy-horse.png" },
  { id: "oak-boat-with-chest", file: "File:EntitySprite oak-boat-with-chest.png" },
  { id: "interaction", file: "File:Blank.png" },
  { id: "item", file: "File:EnvSprite item.png" },
];

test("entity sprites resolve by id alias and display name, skipping missing or non-entity files", () => {
  const links = linkEntitySprites(
    [
      { id: "horse", name: "Horse" },
      { id: "oak_chest_boat", name: "Oak Boat with Chest" },
      { id: "interaction", name: "Interaction" },
      { id: "item", name: "Item" },
      { id: "cushion", name: "Cushion" },
    ],
    bucket,
  );

  expect(links).toEqual({
    horse: "https://minecraft.wiki/images/EntitySprite_creamy-horse.png",
    oak_chest_boat: "https://minecraft.wiki/images/EntitySprite_oak-boat-with-chest.png",
  });
});
