import { RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { ClientThemeProvider } from "@wrksz/themes/client";
import { afterEach, expect, test, vi } from "vitest";

import "#styles/index.css";

const manifest = {
  latest: "26.3",
  versions: [
    {
      id: "26.3",
      datasets: {
        blocks: "26.3/blocks.json",
        items: "26.3/items.json",
        entities: "26.3/entities.json",
      },
    },
    {
      id: "26.2",
      datasets: {
        blocks: "26.2/blocks.json",
        items: "26.2/items.json",
        entities: "26.2/entities.json",
      },
    },
  ],
};

const fields = [
  { key: "name", label: "Name", kind: "string", nullable: false, group: "Test" },
  { key: "id", label: "ID", kind: "string", nullable: false, group: "Test" },
  { key: "destroyTime", label: "Destroy time", kind: "number", nullable: false, group: "Test" },
];

const rows = [{ id: "stone", name: "Stone", destroyTime: 1.5 }];

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("the header controls render while the manifest is still loading", async () => {
  window.history.replaceState({}, "", "/blocks?v=26.3");
  let resolveManifest!: (response: Response) => void;
  const manifestResponse = new Promise<Response>(resolve => {
    resolveManifest = resolve;
  });

  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), window.location.href);
    if (url.pathname.endsWith("/data/manifest.json")) return manifestResponse;
    if (url.pathname.endsWith("/data/26.3/blocks.json")) return json({ version: "26.3", fields, rows });
    if (url.pathname.endsWith("/emojis/manifest.json")) return json({ blocks: {}, items: {} });
    return new Response("not found", { status: 404 });
  });

  const { router } = await import("#src/router.tsx");
  render(
    <ClientThemeProvider>
      <RouterProvider router={router} />
    </ClientThemeProvider>,
  );

  expect(await screen.findByRole("button", { name: "Settings" })).toBeTruthy();
  // The version picker appears only once the manifest is known; while loading the header shows its placeholder.
  expect(document.querySelector(".skeleton-version")).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Minecraft version" })).toBe(null);
  expect(document.querySelector(".table-footer")).toBe(null);

  resolveManifest(json(manifest));

  await waitFor(() => {
    const select = document.querySelector<HTMLSelectElement>("select[aria-label='Minecraft version']");
    expect(select?.disabled).toBe(false);
    expect(select?.value).toBe("26.3");
  });
  await waitFor(() => expect(screen.getByText("Stone", { selector: ".cell-name" })).toBeTruthy());
});
