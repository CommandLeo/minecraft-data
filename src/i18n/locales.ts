import en from "#i18n/langs/en.ts";
import type { Catalog, LocaleDefinition } from "#i18n/types.ts";

/**
 * The default language is bundled; every other language is a lazy chunk. Add one with
 * `{ locale: "it-IT", load: () => import("#i18n/langs/it-IT.ts") }`. The file default-exports a
 * plain object; LocaleDefinition is checked here, so language files need no type import.
 * The picker derives its label from the locale tag until the file loads.
 */
interface LocaleEntry {
  locale: string;
  load?: () => Promise<{ default: LocaleDefinition }>;
}

/** The one type check for the default language; lazy entries are checked by LocaleEntry.load. */
export const defaultDefinition: LocaleDefinition = en;

export const LOCALES: readonly LocaleEntry[] = [
  { locale: defaultDefinition.locale },
  { locale: "zh-CN", load: () => import("#i18n/langs/zh-CN.ts") },
];

const STORAGE_KEY = "mcd:locale";
const loadedDefinitions = new Map<string, LocaleDefinition>([[defaultDefinition.locale, defaultDefinition]]);

export function isLocale(value: string): boolean {
  return LOCALES.some(entry => entry.locale === value);
}

/** The loaded definition, or English until the requested chunk arrives. */
export function localeDefinition(locale: string): LocaleDefinition {
  return loadedDefinitions.get(locale) ?? defaultDefinition;
}

/** The picker label from the language file when loaded, otherwise the native name of the tag. */
export function localeLabel(locale: string): string {
  const loaded = loadedDefinitions.get(locale);
  if (loaded) return loaded.name;
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(locale) ?? locale;
  } catch {
    return locale;
  }
}

/** Imports a non-default language once and caches it; English resolves immediately. */
export async function loadDefinition(
  locale: string,
  entries: readonly LocaleEntry[] = LOCALES,
): Promise<LocaleDefinition> {
  const loaded = loadedDefinitions.get(locale);
  if (loaded) return loaded;

  const entry = entries.find(candidate => candidate.locale === locale);
  if (!entry?.load) return defaultDefinition;

  const definition = (await entry.load()).default;
  if (definition.locale !== locale) throw new Error(`Language file loaded for ${locale} declares ${definition.locale}`);
  loadedDefinitions.set(locale, definition);
  return definition;
}

/** Messages for a loaded locale, with English filling every key it does not translate. */
export function catalogFor(locale: string): Catalog {
  return { ...defaultDefinition.messages, ...localeDefinition(locale).messages };
}

/** A browser tag matches a full locale first, then its language. */
export function matchLocale(tags: readonly string[]): string {
  for (const tag of tags) {
    const normalized = tag.toLowerCase();
    const exact = LOCALES.find(entry => entry.locale.toLowerCase() === normalized);
    if (exact) return exact.locale;
    const language = normalized.split("-")[0];
    const prefix = LOCALES.find(entry => entry.locale.toLowerCase().split("-")[0] === language);
    if (prefix) return prefix.locale;
  }
  return defaultDefinition.locale;
}

export function detectLocale(tags: readonly string[]): string {
  return matchLocale(tags);
}

export function loadLocale(): string {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && isLocale(stored)) return stored;
  } catch {
    // Storage is optional.
  }
  const navigatorLanguages =
    typeof navigator === "undefined" ? [] : (navigator.languages ?? [navigator.language]).filter(Boolean);
  return detectLocale(navigatorLanguages);
}

export function saveLocale(locale: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Storage is optional.
  }
}
