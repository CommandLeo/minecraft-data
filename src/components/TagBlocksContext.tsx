import { createContext, useContext } from "react";

import type { EmojiSets, FamilyMember } from "#lib/data-types.ts";

/** Blocks per block tag, provided once per table so placement chips can list them. */
export const TagBlocksContext = createContext<ReadonlyMap<string, FamilyMember[]> | null>(null);

export function useTagBlocks(): ReadonlyMap<string, FamilyMember[]> | null {
  return useContext(TagBlocksContext);
}

/** Block id to emoji image URL, provided once per table so hover cards can show block icons. */
export const EmojiContext = createContext<Record<string, string>>({});

export function useEmojis(): Record<string, string> {
  return useContext(EmojiContext);
}

/** Every emoji set, for value decorations that need an icon from another set. */
export const ValueEmojiContext = createContext<EmojiSets>({ blocks: {}, items: {}, entities: {} });

export function useValueEmojiSets(): EmojiSets {
  return useContext(ValueEmojiContext);
}
