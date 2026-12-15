import type { DatasetName, FieldMeta } from "#data/fields.ts";
import type { QueryField, QueryValue } from "#lib/query/types.ts";
import type { NumericRanges } from "#lib/range.ts";

export interface FieldInfo extends FieldMeta {
  label: string;
  description?: string;
  unit?: string;
  kind: QueryField["kind"];
  /** String values the field accepts besides its kind, such as sticky's `partial`. */
  literals?: readonly string[];
  /** A numeric field whose values may be unions of exact values and `[min, max]` intervals. */
  range?: boolean;
  /** Some rows store a state-keyed map instead of a scalar. */
  conditional?: boolean;
  nullable: boolean;
  /** Position in the dataset's default columns; undefined when hidden by default. */
  defaultOrder?: number;
  /** Show an emoji slot in this field's cells, even for entries without an emoji. */
  emoji?: boolean;
}

/** Emoji image URLs by id for every generated set. */
export interface EmojiSets {
  blocks: Record<string, string>;
  items: Record<string, string>;
  entities: Record<string, string>;
}

export interface Row {
  id: string | string[];
  rowKey?: string;
  family?: FamilyInfo;
  [key: string]: unknown;
}

export interface FamilyMember {
  id: string;
  name: string;
}

export interface FamilyInfo {
  label: string;
  members: FamilyMember[];
  variantFields?: string[];
  /** The member list is a subset of the dataset family, so single values are not family-wide. */
  filtered?: boolean;
}

export interface FacetValue {
  key: string;
  value: QueryValue;
  label: string;
  /** Set when the value is a stored numeric set; `value` is null then. */
  ranges?: NumericRanges;
  count: number;
}

export interface Facet {
  values: FacetValue[];
}

export interface Dataset {
  name: DatasetName;
  version: string;
  rows: Row[];
  fields: FieldInfo[];
  facets: Map<string, Facet>;
  mapColors: Record<string, string>;
  /** Entry id to emoji image URL for the dataset's own set. */
  emojis: Record<string, string>;
  /** Every emoji set, for decorations that need another one than the dataset's own. */
  emojiSets?: EmojiSets;
  /** Every block tag and the blocks that carry it. */
  tagBlocks: Map<string, FamilyMember[]>;
}
