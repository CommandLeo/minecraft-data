import { RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { ClientThemeProvider } from "@wrksz/themes/client";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";

import "#styles/index.css";

const manifest = {
  latest: "26.3",
  versions: [
    {
      id: "26.3",
      datasets: { blocks: "26.3/blocks.json", items: "26.3/items.json", entities: "26.3/entities.json" },
    },
  ],
};

const fields = [
  {
    key: "name",
    label: "Name",
    kind: "string",
    nullable: false,
    group: "Identity",
    description: "Block display name.",
  },
  {
    key: "destroyTime",
    label: "Destroy time",
    kind: "number",
    nullable: false,
    group: "Physics",
    description: "Hardness in seconds.",
    aliases: ["hardness"],
  },
  { key: "liquid", label: "Liquid", kind: "boolean", nullable: false, group: "Physics", description: "Is a liquid." },
  {
    key: "soundType",
    label: "Sound type",
    kind: "string",
    nullable: false,
    group: "Interaction",
    description: "Sound group.",
  },
];

const rows = [
  { id: "stone", name: "Stone", destroyTime: 1.5, liquid: false, soundType: "stone" },
  { id: "planks", name: "Oak Planks", destroyTime: 2, liquid: false, soundType: "wood" },
  { id: "water", name: "Water", destroyTime: 100, liquid: true, soundType: "stone" },
];

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("the help panel copies a Markdown reference for an LLM", async () => {
  window.history.replaceState({}, "", "/blocks?v=26.3");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), window.location.href);
    if (url.pathname.endsWith("/data/manifest.json")) return json(manifest);
    if (url.pathname.endsWith("/data/26.3/blocks.json")) return json({ version: "26.3", fields, rows });
    if (url.pathname.endsWith("/emojis/manifest.json")) return json({ blocks: {}, items: {} });
    return new Response("not found", { status: 404 });
  });
  const writeText = vi.spyOn(navigator.clipboard, "writeText");

  const { router } = await import("#src/router.tsx");
  render(
    <ClientThemeProvider>
      <RouterProvider router={router} />
    </ClientThemeProvider>,
  );

  const user = userEvent.setup();
  await waitFor(() => expect(document.querySelector(".cell-name")).not.toBe(null));
  await user.click(screen.getByRole("button", { name: "Search syntax help" }));
  const firstExample = document.querySelector(".help-example");
  expect(firstExample?.querySelector(".tok-field")?.textContent).toBe("destroyTime");
  expect(firstExample?.querySelector(".tok-keyword")?.textContent).toBe("AND");
  await user.click(await screen.findByRole("button", { name: "Copy for LLM" }));

  await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  const text = writeText.mock.calls[0]?.[0] as string;
  expect(text).toContain("# Minecraft Data query syntax: Blocks · Minecraft 26.3");
  expect(text).toContain(
    "- **destroyTime** (number; aliases: hardness, breakTime): Hardness in seconds; -1 means unbreakable.",
  );
  expect(text).toContain("Common values: stone, wood");
  expect(text).toContain("- `soundType IN [wood, stone]`");
  await screen.findByRole("button", { name: "Copied" });
});
