import { useEffect, useState } from "react";

import { useI18n } from "#i18n/index.tsx";
import { loadNames, loadedNames } from "#lib/dataset.ts";
import type { NameMaps } from "#lib/names.ts";

/** Loads the active locale's name maps for a data version; null means use canonical English names. */
export function useNameMaps(version: string): NameMaps | null {
  const { locale } = useI18n();
  const key = `${version}:${locale}`;
  const cached = loadedNames(version, locale);
  const [loaded, setLoaded] = useState<{ key: string; names: NameMaps | null } | null>(null);

  useEffect(() => {
    if (cached !== undefined) return;
    let active = true;
    void loadNames(version, locale).then(names => {
      if (active) setLoaded({ key, names });
    });
    return () => {
      active = false;
    };
  }, [version, locale, key, cached]);

  if (cached !== undefined) return cached;
  return loaded?.key === key ? loaded.names : null;
}
