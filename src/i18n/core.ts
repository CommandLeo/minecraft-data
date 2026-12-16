import en from "#i18n/langs/en.ts";
import { catalogFor, defaultDefinition, isLocale, loadDefinition, loadLocale, saveLocale } from "#i18n/locales.ts";
import type { Catalog, LocaleDefinition, Message, Params, RichMessage } from "#i18n/types.ts";

export type MessageKey = keyof typeof en.messages;
export type RichKey = keyof typeof en.rich;

let activeLocale = defaultDefinition.locale;
let activeCatalog: Catalog = defaultDefinition.messages;
const fallbackMessages: Catalog = defaultDefinition.messages;
const fallbackRich: Record<string, RichMessage> = en.rich;
let activeRich = fallbackRich;
let initialization: Promise<void> | null = null;
let localeRequest = 0;

const listeners = new Set<() => void>();
const pluralRules = new Map<string, Intl.PluralRules>();
const numberFormats = new Map<string, Intl.NumberFormat>();
const collators = new Map<string, Intl.Collator>();

function interpolate(template: string, params: Params | undefined, locale: string): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    return typeof value === "number" ? formatNumber(value, locale) : String(value);
  });
}

function pluralRulesFor(locale: string): Intl.PluralRules {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRules.set(locale, rules);
  }
  return rules;
}

/** Resolves one message, choosing a plural form from `params.count`. */
export function translate(catalog: Catalog, key: string, params?: Params, locale = activeLocale): string {
  const entry = catalog[key] ?? fallbackMessages[key];
  if (entry === undefined) return key;
  if (typeof entry === "string") return interpolate(entry, params, locale);

  const count = Number(params?.count ?? 0);
  const category = pluralRulesFor(locale).select(count);
  return interpolate(entry[category] ?? entry.other, params, locale);
}

/** The template before interpolation, for rendering messages with React nodes. */
export function rawMessage(key: MessageKey): string {
  const entry: Message | undefined = activeCatalog[key] ?? fallbackMessages[key];
  if (typeof entry === "string") return entry;
  return entry?.other ?? key;
}

export function t(key: MessageKey, params?: Params): string {
  return translate(activeCatalog, key, params, activeLocale);
}

/** A rich message as tokens, so the renderer never parses markup from a string. */
export function richMessage(key: RichKey): RichMessage {
  return activeRich[key] ?? fallbackRich[key] ?? [];
}

export function getLocale(): string {
  return activeLocale;
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function activate(definition: LocaleDefinition, persist = true): void {
  activeLocale = definition.locale;
  activeCatalog = catalogFor(definition.locale);
  activeRich = definition.rich ? { ...fallbackRich, ...definition.rich } : fallbackRich;
  if (persist) saveLocale(activeLocale);
  if (typeof document !== "undefined") document.documentElement.lang = activeLocale;
  for (const listener of listeners) listener();
}

/** Loads the saved or browser locale before the first render when it is not the bundled default. */
export function initializeLocale(): Promise<void> {
  initialization ??= loadDefinition(loadLocale())
    .then(definition => activate(definition, false))
    .catch(error => {
      console.error("Could not load the saved language; using English.", error);
    });
  return initialization;
}

/** Loads the chunk and any locale-dependent data first, so listeners never re-render with a half-loaded language. */
export async function setLocale(locale: string, prepare?: () => Promise<void>): Promise<boolean> {
  if (!isLocale(locale)) return false;
  if (locale === activeLocale) return true;

  const request = ++localeRequest;
  let definition: LocaleDefinition;
  try {
    [definition] = await Promise.all([loadDefinition(locale), prepare?.()]);
  } catch (error) {
    console.error(`Could not load the ${locale} language.`, error);
    return false;
  }
  if (request !== localeRequest) return false;
  activate(definition);
  return true;
}

export function formatNumber(value: number, locale = activeLocale): string {
  let formatter = numberFormats.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
    numberFormats.set(locale, formatter);
  }
  return formatter.format(value);
}

export function getCollator(locale = activeLocale): Intl.Collator {
  let collator = collators.get(locale);
  if (!collator) {
    collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
    collators.set(locale, collator);
  }
  return collator;
}

if (typeof document !== "undefined") document.documentElement.lang = activeLocale;
