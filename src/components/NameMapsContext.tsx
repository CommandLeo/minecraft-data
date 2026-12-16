import { createContext, useContext } from "react";

import type { DatasetName } from "#data/fields.ts";
import type { NameMaps } from "#lib/names.ts";

interface NameLookup {
  dataset: DatasetName;
  names: NameMaps | null;
}

const NameMapsContext = createContext<NameLookup>({ dataset: "blocks", names: null });

export const NameMapsProvider = NameMapsContext.Provider;

export function useNameLookup(): NameLookup {
  return useContext(NameMapsContext);
}
