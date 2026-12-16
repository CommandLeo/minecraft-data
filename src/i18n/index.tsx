import { Fragment, useCallback, useMemo, useSyncExternalStore, type ReactNode } from "react";

import {
  formatNumber,
  getLocale,
  rawMessage,
  richMessage,
  setLocale,
  subscribeLocale,
  t,
  type MessageKey,
  type RichKey,
} from "#i18n/core.ts";
import type { Params, RichMessage } from "#i18n/types.ts";

export { LOCALES } from "#i18n/locales.ts";

interface I18n {
  locale: string;
  setLocale: (locale: string, prepare?: () => Promise<void>) => Promise<boolean>;
  t: (key: MessageKey, params?: Params) => string;
  formatNumber: (value: number) => string;
  rich: (key: MessageKey, params: Record<string, ReactNode | string | number>) => ReactNode;
  richMessage: (key: RichKey) => RichMessage;
}

function renderRich(template: string, params: Record<string, ReactNode | string | number>): ReactNode {
  return template.split(/(\{\w+\})/g).map((part, index) => {
    const match = /^\{(\w+)\}$/.exec(part);
    if (!match) return part;
    return <Fragment key={index}>{params[match[1]!]}</Fragment>;
  });
}

/** Subscribes the caller to locale changes; the returned functions always read the active locale. */
export function useI18n(): I18n {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale);
  const rich = useCallback(
    (key: MessageKey, params: Record<string, ReactNode | string | number>) => renderRich(rawMessage(key), params),
    [],
  );

  return useMemo(() => ({ locale, setLocale, t, formatNumber, rich, richMessage }), [locale, rich]);
}
