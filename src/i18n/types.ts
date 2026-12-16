import type { DatasetFieldKey, DatasetName } from "#data/fields.ts";
import type { RichKey } from "#i18n/core.ts";

export type Params = Record<string, string | number | undefined>;

/** A plain string, or its plural forms keyed by `Intl.PluralRules` category. */
export type Message = string | ({ other: string } & Partial<Record<string, string>>);

export type Catalog = Record<string, Message>;

export interface FieldOverride {
  label?: string;
  description?: string;
}

/** One piece of a rich message: plain copy or an inline code span. */
type RichToken = string | { code: string };
export type RichMessage = readonly RichToken[];

/** One language file: flat interface messages plus field metadata overrides. */
export interface LocaleDefinition {
  /** BCP 47 tag, also used for `Intl` formatting. */
  locale: string;
  /** Name shown in the language picker. */
  name: string;
  messages: Catalog;
  /** Messages with inline code, kept as tokens instead of markup strings. */
  rich?: Partial<Record<RichKey, RichMessage>>;
  /** Value label translations keyed by field key and raw value; `*` holds labels shared across fields. */
  values?: Record<string, Record<string, string>>;
  /** English group name to its translation. */
  fieldGroups: Record<string, string>;
  /** Overrides keyed by the dataset's field keys; an unknown key is a type error. */
  fields?: { [D in DatasetName]?: Partial<Record<DatasetFieldKey<D>, FieldOverride>> };
}
