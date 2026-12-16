import { afterEach, expect, test, vi } from "vitest";

import { getLocale, setLocale, subscribeLocale } from "#i18n/core.ts";
import { loadNames, loadedNames } from "#lib/dataset.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("English never requests names", async () => {
  const fetchMock = vi.fn(async () => new Response("not found", { status: 404 }));
  vi.stubGlobal("fetch", fetchMock);

  await expect(loadNames("name-loading-en", "en")).resolves.toBe(null);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(loadedNames("name-loading-en", "en")).toBe(undefined);
});

test("names load once per version and locale and are readable synchronously", async () => {
  const manifest = {
    latest: "name-loading-zh",
    versions: [
      {
        id: "name-loading-zh",
        datasets: {},
        names: { "zh-CN": "name-loading-zh/names/zh-CN.json" },
      },
    ],
  };
  const names = { blocks: { stone: "石头" }, items: {}, entities: {} };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/data/manifest.json")) return new Response(JSON.stringify(manifest));
    if (url.endsWith("/data/name-loading-zh/names/zh-CN.json")) return new Response(JSON.stringify(names));
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  expect(loadedNames("name-loading-zh", "zh-CN")).toBe(undefined);

  const first = loadNames("name-loading-zh", "zh-CN");
  const second = loadNames("name-loading-zh", "zh-CN");
  expect(second).toBe(first);
  await expect(first).resolves.toEqual(names);
  expect(loadedNames("name-loading-zh", "zh-CN")).toEqual(names);
  expect(fetchMock).toHaveBeenCalledTimes(2);

  await expect(loadNames("name-loading-zh", "zh-CN")).resolves.toEqual(names);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await expect(loadNames("name-loading-zh", "ja-JP")).resolves.toBe(null);
});

test("switching language waits for the preparation before notifying listeners", async () => {
  await setLocale("en");
  let release: (() => void) | undefined;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  let prepared = 0;
  const events: string[] = [];
  const unsubscribe = subscribeLocale(() => events.push("changed"));
  try {
    const switching = setLocale("zh-CN", () => {
      prepared += 1;
      return gate;
    });
    expect(prepared).toBe(1);
    await Promise.resolve();
    expect(events).toEqual([]);
    expect(getLocale()).toBe("en");

    release?.();
    await expect(switching).resolves.toBe(true);
    expect(events).toEqual(["changed"]);
    expect(getLocale()).toBe("zh-CN");
  } finally {
    unsubscribe();
    await setLocale("en");
  }
});
