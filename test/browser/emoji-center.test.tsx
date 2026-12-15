import { RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { ClientThemeProvider } from "@wrksz/themes/client";
import { afterEach, expect, test, vi } from "vitest";

import "#styles/index.css";

const manifest = {
  latest: "26.3",
  versions: [{ id: "26.3", datasets: { blocks: "26.3/blocks.json" } }],
};

const fields = [
  { key: "name", label: "Name", kind: "string", nullable: false, emoji: true, group: "Test" },
  { key: "id", label: "ID", kind: "string", nullable: false, group: "Test" },
];

const rows = [
  {
    id: "polished_blackstone_brick_stairs",
    name: "Polished Blackstone Brick Stairs With A Very Long Wrapping Name",
  },
];

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("a wrapped name centers its emoji vertically", async () => {
  window.history.replaceState({}, "", "/blocks?v=26.3");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), window.location.href);
    if (url.pathname.endsWith("/data/manifest.json")) return json(manifest);
    if (url.pathname.endsWith("/blocks.json")) return json({ version: "26.3", fields, rows });
    if (url.pathname.endsWith("/emojis/manifest.json")) return json({ blocks: {}, items: {} });
    return new Response("not found", { status: 404 });
  });

  const { router } = await import("#src/router.tsx");
  render(
    <ClientThemeProvider>
      <RouterProvider router={router} />
    </ClientThemeProvider>,
  );

  const name = await screen.findByText(/Polished Blackstone/, { selector: ".cell-name" });
  await waitFor(() => expect(name.getBoundingClientRect().height).toBeGreaterThan(30));
  const emoji = name.querySelector(".block-emoji") as HTMLElement;
  const nameRect = name.getBoundingClientRect();
  const emojiRect = emoji.getBoundingClientRect();
  expect(Math.abs(nameRect.top + nameRect.height / 2 - (emojiRect.top + emojiRect.height / 2))).toBeLessThan(1);
});
