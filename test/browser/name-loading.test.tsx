import { afterEach, expect, test, vi } from "vitest";

import { setLocale } from "#i18n/core.ts";
import { loadedNames } from "#lib/dataset.ts";
import { loadDatasetRoute } from "#pages/DatasetRoute.tsx";

afterEach(async () => {
  vi.unstubAllGlobals();
  await setLocale("en");
  localStorage.clear();
});

test("dataset routes load names only for non-English locales", async () => {
  const manifest = {
    latest: "name-loading-zh",
    versions: [
      {
        id: "name-loading-zh",
        datasets: { blocks: "name-loading-zh/blocks.json" },
        names: { "zh-CN": "name-loading-zh/names/zh-CN.json" },
      },
      {
        id: "name-loading-en",
        datasets: { blocks: "name-loading-en/blocks.json" },
      },
    ],
  };
  const names = { blocks: { stone: "石头" }, items: {}, entities: {} };
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith("/data/manifest.json")) return new Response(JSON.stringify(manifest));
      if (url.endsWith("/data/name-loading-zh/blocks.json")) {
        return new Response(JSON.stringify({ version: "name-loading-zh", fields: [], rows: [] }));
      }
      if (url.endsWith("/data/name-loading-en/blocks.json")) {
        return new Response(JSON.stringify({ version: "name-loading-en", fields: [], rows: [] }));
      }
      if (url.endsWith("/data/name-loading-zh/names/zh-CN.json")) return new Response(JSON.stringify(names));
      return new Response("not found", { status: 404 });
    }),
  );

  await setLocale("zh-CN");
  await loadDatasetRoute("blocks", "name-loading-zh");
  expect(urls.some(url => url.endsWith("/names/zh-CN.json"))).toBe(true);
  expect(loadedNames("name-loading-zh", "zh-CN")).toEqual(names);

  urls.length = 0;
  await setLocale("en");
  await loadDatasetRoute("blocks", "name-loading-en");
  expect(urls.some(url => url.includes("/names/"))).toBe(false);
  expect(loadedNames("name-loading-en", "zh-CN")).toBe(undefined);
});
