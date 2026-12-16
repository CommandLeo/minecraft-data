import {
  redirect,
  useLoaderData,
  useNavigate,
  useRouter,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useCallback } from "react";

import { DATASET_ROUTES, type DatasetName } from "#data/fields.ts";
import { getLocale, t } from "#i18n/core.ts";
import { useI18n } from "#i18n/index.tsx";
import type { Dataset } from "#lib/data-types.ts";
import { loadDataset, loadManifest, loadNames, setActiveDatasetVersion } from "#lib/dataset.ts";
import { MAX_FILTERS_LENGTH } from "#lib/filters.ts";
import { datasetPath, resolveVersion } from "#lib/manifest.ts";
import { MAX_QUERY_LENGTH } from "#lib/query/syntax.ts";
import { DatasetPage } from "#pages/DatasetPage.tsx";

interface DatasetSearch {
  v?: string;
  q?: string;
  prop?: string;
  filter?: string;
}

interface DatasetLoaderData {
  dataset: Dataset;
  version: string;
}

/** Sends a missing, removed or aliased version to the version the manifest resolves to. */
export async function redirectDatasetVersion(name: DatasetName, search: DatasetSearch): Promise<void> {
  const manifest = await loadManifest();
  const version = resolveVersion(manifest, search.v);
  if (!version || version === search.v) return;
  throw redirect({
    to: DATASET_ROUTES[name],
    search: { v: version, q: search.q, prop: search.prop, filter: search.filter },
    replace: true,
  });
}

export async function loadDatasetRoute(name: DatasetName, requested: string | undefined): Promise<DatasetLoaderData> {
  const manifest = await loadManifest();
  const version = resolveVersion(manifest, requested) ?? manifest.latest;
  const path = datasetPath(manifest, version, name);
  if (!path) throw new Error(t("error.noData", { dataset: name, version }));
  setActiveDatasetVersion(version);
  const [dataset] = await Promise.all([loadDataset(version, name, path), loadNames(version, getLocale())]);
  return { dataset, version };
}

function DatasetRoutePage({ name }: { name: DatasetName }) {
  const search = useRouterState({ select: state => state.location.search }) as DatasetSearch;
  const navigate = useNavigate();
  const to = DATASET_ROUTES[name];
  const { dataset, version } = useLoaderData({ from: to }) as DatasetLoaderData;

  const onQueryChange = useCallback(
    (query: string) => {
      navigate({
        to,
        search: previous => ({ v: previous.v, q: query || undefined, prop: previous.prop, filter: previous.filter }),
        replace: true,
        // The URL mirrors the local state; typing must not scroll the page back to the top.
        resetScroll: false,
      });
    },
    [navigate, to],
  );

  const onColumnsChange = useCallback(
    (columns: string | undefined) => {
      navigate({
        to,
        search: previous => ({ v: previous.v, q: previous.q, prop: columns, filter: previous.filter }),
        replace: true,
        resetScroll: false,
      });
    },
    [navigate, to],
  );

  const onFiltersChange = useCallback(
    (filters: string | undefined) => {
      navigate({
        to,
        search: previous => ({ v: previous.v, q: previous.q, prop: previous.prop, filter: filters }),
        replace: true,
        resetScroll: false,
      });
    },
    [navigate, to],
  );

  return (
    <DatasetPage
      key={`${name}:${version}`}
      name={name}
      dataset={dataset}
      query={search.q ?? ""}
      columns={search.prop}
      filters={search.filter}
      onQueryChange={onQueryChange}
      onColumnsChange={onColumnsChange}
      onFiltersChange={onFiltersChange}
    />
  );
}

function DatasetError({ name, error }: { name: DatasetName; error: unknown }) {
  const { t: translate } = useI18n();
  const router = useRouter();
  return (
    <section className="page page-state">
      <h1 className="page-title">{translate("page.heading", { dataset: translate(`dataset.${name}.title`) })}</h1>
      <p className="page-subtitle">{translate("dataset.error")}</p>
      <div className="error-panel">
        <p>{error instanceof Error ? error.message : String(error)}</p>
        <button type="button" className="button" onClick={() => void router.invalidate()}>
          {translate("common.retry")}
        </button>
      </div>
    </section>
  );
}

export function datasetRouteOptions(name: DatasetName) {
  return {
    validateSearch: (search: Record<string, unknown>) => ({
      q: typeof search.q === "string" && search.q && search.q.length <= MAX_QUERY_LENGTH ? search.q : undefined,
      prop: typeof search.prop === "string" && search.prop ? search.prop : undefined,
      filter:
        typeof search.filter === "string" && search.filter && search.filter.length <= MAX_FILTERS_LENGTH
          ? search.filter
          : undefined,
    }),
    component: () => <DatasetRoutePage name={name} />,
    errorComponent: ({ error }: ErrorComponentProps) => <DatasetError name={name} error={error} />,
  };
}
