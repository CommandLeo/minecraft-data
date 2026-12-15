import { createRouter, useRouterState } from "@tanstack/react-router";

import { DatasetSkeleton } from "#components/DatasetSkeleton.tsx";
import { datasetForPath } from "#data/fields.ts";
import { useI18n } from "#i18n/index.tsx";
import { routeTree } from "#src/routeTree.gen.ts";

function PendingDataset() {
  const { t } = useI18n();
  const pathname = useRouterState({ select: state => state.location.pathname });
  const name = datasetForPath(pathname);
  return <DatasetSkeleton title={t(`dataset.${name}.title`)} version={null} />;
}

function stringifySearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value !== undefined && value !== null) params.set(key, String(value));
  }
  const result = params.toString();
  return result ? `?${result}` : "";
}

function parseSearch(search: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(search.startsWith("?") ? search.slice(1) : search));
}

export const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  defaultPendingComponent: PendingDataset,
  defaultPendingMs: 0,
  defaultPendingMinMs: 0,
  stringifySearch,
  parseSearch,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
