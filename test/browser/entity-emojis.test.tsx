import { RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { ClientThemeProvider } from "@wrksz/themes/client";
import { afterEach, expect, test, vi } from "vitest";

import "../../src/styles/index.css";

const manifest = {
  latest: "26.3",
  versions: [{ id: "26.3", datasets: { entities: "26.3/entities.json" } }],
};

const fields = [
  { key: "name", label: "Name", kind: "string", nullable: false },
  { key: "id", label: "ID", kind: "string", nullable: false },
].map(field => ({ ...field, group: "Identity" }));

const rows = [
  { id: "zombie_villager", name: "Zombie Villager" },
  { id: "giant", name: "Giant" },
];

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
}

async function renderEntities(entityManifest: Record<string, unknown>) {
  window.history.replaceState({}, "", "/entities?v=26.3");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), window.location.href);
    if (url.pathname.endsWith("/data/manifest.json")) return json(manifest);
    if (url.pathname.endsWith("/entities.json")) return json({ version: "26.3", fields, rows });
    if (url.pathname.endsWith("/emojis/manifest.json")) return json({ blocks: {}, items: {} });
    if (url.pathname.endsWith("/emojis/entities/manifest.json")) return json(entityManifest);
    return new Response("not found", { status: 404 });
  });

  const { router } = await import("../../src/router.tsx");
  render(
    <ClientThemeProvider>
      <RouterProvider router={router} />
    </ClientThemeProvider>,
  );

  return {
    zombie: await screen.findByText("Zombie Villager", { selector: ".cell-name" }),
    giant: await screen.findByText("Giant", { selector: ".cell-name" }),
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("entity names show their sprite and keep the slot when missing", async () => {
  const sprite = "/test/zombie_villager.png";
  const { zombie, giant } = await renderEntities({ entities: { zombie_villager: sprite } });

  await waitFor(() => expect(zombie.querySelector("img")?.getAttribute("src")).toBe(sprite));
  expect(giant.querySelector(".block-emoji")).not.toBeNull();
  expect(giant.querySelector("img")).toBeNull();
});
