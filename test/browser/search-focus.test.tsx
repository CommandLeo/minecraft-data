import { RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { ClientThemeProvider } from "@wrksz/themes/client";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";

import "#styles/index.css";

const manifest = {
  latest: "26.3",
  versions: [{ id: "26.3", datasets: { blocks: "26.3/blocks.json" } }],
};

const fields = [
  { key: "name", label: "Name", kind: "string", nullable: false, group: "Test" },
  { key: "id", label: "ID", kind: "string", nullable: false, group: "Test" },
  { key: "destroyTime", label: "Destroy time", kind: "number", nullable: false, group: "Test" },
  { key: "liquid", label: "Liquid", kind: "boolean", nullable: false, group: "Test" },
];

const rows = [
  { id: "stone", name: "Stone", destroyTime: 1.5, liquid: false },
  { id: "water", name: "Water", destroyTime: 100, liquid: true },
  { id: "lamp", name: "Lamp", destroyTime: 0.3, liquid: false },
];

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("tabbing out of the search closes suggestions and continues the page order", async () => {
  window.history.replaceState({}, "", "/blocks?v=26.3");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), window.location.href);
    if (url.pathname.endsWith("/data/manifest.json")) return json(manifest);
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

  const search = await screen.findByRole("combobox", { name: /Search blocks/i });
  (search as HTMLInputElement).focus();
  await waitFor(() => expect(document.querySelector(".suggestions-panel")).not.toBe(null));

  const user = userEvent.setup();
  await user.tab();
  await waitFor(() => expect(document.querySelector(".suggestions-panel")).toBe(null));
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Search syntax help");

  await user.tab();
  expect(document.activeElement?.classList.contains("columns-button")).toBe(true);

  await user.tab();
  expect(document.activeElement?.classList.contains("menu-button")).toBe(true);
});
