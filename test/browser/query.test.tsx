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
    {
      id: "26.1",
      datasets: {
        blocks: "26.1/blocks.json",
      },
    },
    {
      id: "26.0",
      datasets: {
        blocks: "26.0/blocks.json",
      },
    },
  ],
};

const fields = [
  { key: "name", label: "Name", kind: "string", nullable: false, group: "Test" },
  { key: "id", label: "ID", kind: "string", nullable: false, group: "Test" },
  { key: "destroyTime", label: "Destroy time", kind: "number", nullable: false, group: "Test" },
  { key: "liquid", label: "Liquid", kind: "boolean", nullable: false, group: "Test" },
  {
    key: "fullCube",
    label: "Full cube",
    kind: "boolean",
    conditional: true,
    nullable: false,
    group: "Test",
  },
];

const rows = [
  { id: "stone", name: "Stone", destroyTime: 1.5, liquid: false, fullCube: true },
  { id: "water", name: "Water", destroyTime: 100, liquid: true, fullCube: false },
  { id: "lamp", name: "Lamp", destroyTime: 0.3, liquid: false, fullCube: true },
];

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("the query bar keeps the caret, follows the URL, and writes filters to it", async () => {
  window.history.replaceState({}, "", "/blocks?v=26.3&q=stone");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), window.location.href);
    if (url.pathname.endsWith("/data/manifest.json")) return json(manifest);
    if (url.pathname.endsWith("/data/26.3/blocks.json")) return json({ version: "26.3", fields, rows });
    if (url.pathname.endsWith("/data/26.2/blocks.json"))
      return json({
        version: "26.2",
        fields,
        rows: [
          {
            id: "ancient_debris",
            name: "Ancient Debris",
            destroyTime: 30,
            liquid: false,
            fullCube: true,
          },
        ],
      });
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
  await waitFor(() => expect((search as HTMLInputElement).value).toBe("stone"));

  const user = userEvent.setup();
  await user.clear(search);
  await user.type(search, "stone AND liquid");
  await waitFor(() => expect((search as HTMLInputElement).value).toBe("stone AND liquid"));
  (search as HTMLInputElement).focus();
  (search as HTMLInputElement).setSelectionRange(5, 5);
  await new Promise(resolve => setTimeout(resolve, 50));
  (search as HTMLInputElement).setSelectionRange(5, 5);
  await user.keyboard("x");
  expect((search as HTMLInputElement).value).toBe("stonex AND liquid");
  expect((search as HTMLInputElement).selectionStart).toBe(6);
  await waitFor(() => expect(new URLSearchParams(window.location.search).get("q")).toBe("stonex AND liquid"));

  await router.navigate({
    to: "/blocks",
    search: { v: "26.3", q: "water", prop: undefined, filter: undefined },
  });
  await waitFor(() => expect(new URLSearchParams(window.location.search).get("q")).toBe("water"));
  await waitFor(() => expect((search as HTMLInputElement).value).toBe("water"));

  window.history.back();
  await waitFor(() => expect((search as HTMLInputElement).value).toBe("stonex AND liquid"));

  await router.navigate({
    to: "/blocks",
    search: { v: "26.3", q: "water", prop: undefined, filter: undefined },
  });
  await user.click(screen.getByRole("heading", { name: /Minecraft Blocks/i }));
  await user.click(screen.getByRole("button", { name: /Filter Name/i }));
  await waitFor(() => expect(document.querySelector(".popover-positioner")?.parentElement).toBe(document.body));
  await user.click(await screen.findByRole("button", { name: "Deselect all" }));
  await waitFor(() => expect(window.location.search).toContain("filter="));
  await user.click(screen.getByText("Stone", { selector: ".checkbox-text" }));
  await waitFor(() => expect(decodeURIComponent(window.location.search)).toContain("s:Stone"));

  await router.navigate({
    to: "/blocks",
    search: { v: "26.3", q: "Destroy time > 50", prop: undefined, filter: undefined },
  });
  await waitFor(() => expect(screen.getByText("Water", { selector: ".cell-name" })).toBeTruthy());
  expect(screen.queryByText("Stone", { selector: ".cell-name" })).toBe(null);

  await router.navigate({
    to: "/blocks",
    search: { v: "26.2", q: undefined, prop: undefined, filter: undefined },
  });
  await waitFor(() => expect(screen.getByText("Ancient Debris", { selector: ".cell-name" })).toBeTruthy());
  expect(new URLSearchParams(window.location.search).get("v")).toBe("26.2");
});

test("a completion at the caret inserts there and can be undone", async () => {
  window.history.replaceState({}, "", "/blocks?v=26.3&q=liquid%3Dtrue");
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

  await router.navigate({ to: "/blocks", search: { v: "26.3", q: "liquid=true", prop: undefined, filter: undefined } });
  const search = (await screen.findByRole("combobox", { name: /Search blocks/i })) as HTMLInputElement;
  await waitFor(() => expect(search.value).toBe("liquid=true"));

  const user = userEvent.setup();
  await user.click(search);
  await waitFor(() => expect(search.getAttribute("aria-expanded")).toBe("true"));
  search.setSelectionRange(0, 0);
  // Ark uses Home to highlight the list, so nudge the caret instead and let keyup sync the state.
  await user.keyboard("{ArrowLeft}");

  await user.keyboard("{Enter}");
  await waitFor(() => expect(search.value).toBe("AND liquid=true"));
  expect(search.selectionStart).toBe(4);

  await user.keyboard("{Control>}z{/Control}");
  await waitFor(() => expect(search.value).toBe("liquid=true"));
});

test("double clicking a word suggests for that word, not its empty prefix", async () => {
  window.history.replaceState({}, "", "/blocks?v=26.3&q=liquid");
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

  await router.navigate({ to: "/blocks", search: { v: "26.3", q: "liquid", prop: undefined, filter: undefined } });
  const search = (await screen.findByRole("combobox", { name: /Search blocks/i })) as HTMLInputElement;
  await waitFor(() => expect(search.value).toBe("liquid"));

  const user = userEvent.setup();
  await user.click(search);
  await user.dblClick(search);
  await waitFor(() => expect(search.getAttribute("aria-expanded")).toBe("true"));
  expect(search.selectionStart).toBe(0);

  // The selection ends after the word, so the list must match the whole word instead of listing every property.
  await waitFor(() =>
    expect([...document.querySelectorAll(".suggestion-label")].map(node => node.textContent)).toEqual(["Liquid"]),
  );
});

test("opening the search suggestions closes the properties menu and keeps the suggestions open", async () => {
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

  const user = userEvent.setup();
  await router.navigate({ to: "/blocks", search: { v: "26.3", q: undefined, prop: undefined, filter: undefined } });
  await user.click(await screen.findByRole("button", { name: /Properties/ }));
  expect(await screen.findByText("Choose which properties appear in the table.")).toBeTruthy();

  const search = screen.getByRole("combobox", { name: /Search blocks/i });
  await user.click(search);

  await waitFor(() => expect(screen.queryByText("Choose which properties appear in the table.")).toBe(null));
  // The properties popover unmounts a beat later; the suggestions must survive that removal.
  await new Promise(resolve => setTimeout(resolve, 300));
  expect(search.getAttribute("aria-expanded")).toBe("true");
});

test("a space typed into an empty query settles instead of re-rendering forever", async () => {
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

  await router.navigate({ to: "/blocks", search: { v: "26.3", q: undefined, prop: undefined, filter: undefined } });
  const search = (await screen.findByRole("combobox", { name: /Search blocks/i })) as HTMLInputElement;

  const user = userEvent.setup();
  await user.click(search);
  await waitFor(() => expect(search.getAttribute("aria-expanded")).toBe("true"));
  await user.keyboard("{ArrowDown}");

  // A whitespace-only query must settle; re-setting the last valid query every render crashed the page.
  await user.keyboard(" ");
  await waitFor(() => expect(search.value).toBe(" "));
  await new Promise(resolve => setTimeout(resolve, 300));
  expect(screen.queryByRole("combobox", { name: /Search blocks/i })).toBe(search);
});

test("a long value list scrolls and reaches its last suggestion from the keyboard", async () => {
  window.history.replaceState({}, "", "/blocks?v=26.1");
  const manyRows = Array.from({ length: 60 }, (_, index) => ({
    id: `block_${index}`,
    name: `Block ${String(index).padStart(2, "0")}`,
    destroyTime: index,
    liquid: false,
    fullCube: true,
  }));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), window.location.href);
    if (url.pathname.endsWith("/data/manifest.json")) return json(manifest);
    if (url.pathname.endsWith("/blocks.json")) return json({ version: "26.1", fields, rows: manyRows });
    if (url.pathname.endsWith("/emojis/manifest.json")) return json({ blocks: {}, items: {} });
    return new Response("not found", { status: 404 });
  });

  const { router } = await import("#src/router.tsx");
  render(
    <ClientThemeProvider>
      <RouterProvider router={router} />
    </ClientThemeProvider>,
  );

  await router.navigate({ to: "/blocks", search: { v: "26.1", q: undefined, prop: undefined, filter: undefined } });
  const search = (await screen.findByRole("combobox", { name: /Search blocks/i })) as HTMLInputElement;
  const user = userEvent.setup();
  await user.click(search);
  window.scrollTo(0, 50);
  await user.type(search, "name = ");
  await waitFor(() => expect(new URLSearchParams(window.location.search).get("q")).toBe("name = "));
  // Syncing the query into the URL must not scroll the page back to the top.
  expect(window.scrollY).toBe(50);
  await waitFor(() => expect(search.getAttribute("aria-expanded")).toBe("true"));
  await waitFor(() => expect(document.querySelector(".suggestion-scroll")).toBeTruthy());

  const scroller = document.querySelector(".suggestion-scroll") as HTMLElement;
  const panel = document.querySelector(".suggestions-panel") as HTMLElement;
  const footer = document.querySelector(".suggestion-footer") as HTMLElement;
  expect(scroller.getAttribute("role")).toBe("group");
  expect(scroller.getAttribute("aria-label")).toBe("Values (60)");
  expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
  expect(document.querySelectorAll(".suggestion-item").length).toBeLessThan(60);

  const footerRect = footer.getBoundingClientRect();
  expect(panel.getBoundingClientRect().bottom - footerRect.bottom).toBeLessThan(8);
  scroller.scrollTop = scroller.scrollHeight / 2;
  expect(Math.abs(footer.getBoundingClientRect().top - footerRect.top)).toBeLessThan(1);

  await user.keyboard("{End}");
  await screen.findByText("Block 59", { selector: ".suggestion-label" });

  await user.keyboard("{Enter}");
  await waitFor(() => expect(search.value).toContain("Block 59"));
});

test("a scrollable short list keeps the hints pinned while navigating", async () => {
  window.history.replaceState({}, "", "/blocks?v=26.0");
  const manyRows = Array.from({ length: 20 }, (_, index) => ({
    id: `block_${index}`,
    name: `Block ${String(index).padStart(2, "0")}`,
    destroyTime: index,
    liquid: false,
    fullCube: true,
  }));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), window.location.href);
    if (url.pathname.endsWith("/data/manifest.json")) return json(manifest);
    if (url.pathname.endsWith("/blocks.json")) return json({ version: "26.0", fields, rows: manyRows });
    if (url.pathname.endsWith("/emojis/manifest.json")) return json({ blocks: {}, items: {} });
    return new Response("not found", { status: 404 });
  });

  const { router } = await import("#src/router.tsx");
  render(
    <ClientThemeProvider>
      <RouterProvider router={router} />
    </ClientThemeProvider>,
  );

  await router.navigate({ to: "/blocks", search: { v: "26.0", q: undefined, prop: undefined, filter: undefined } });
  const search = (await screen.findByRole("combobox", { name: /Search blocks/i })) as HTMLInputElement;
  const user = userEvent.setup();
  await user.click(search);
  await user.type(search, "name = ");
  await waitFor(() => expect(search.getAttribute("aria-expanded")).toBe("true"));
  await waitFor(() => expect(document.querySelectorAll(".suggestion-item").length).toBe(20));

  const scroller = document.querySelector(".suggestion-scroll") as HTMLElement;
  const panel = document.querySelector(".suggestions-panel") as HTMLElement;
  const footer = document.querySelector(".suggestion-footer") as HTMLElement;
  expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);

  const footerRect = footer.getBoundingClientRect();
  expect(panel.getBoundingClientRect().bottom - footerRect.bottom).toBeLessThan(8);

  await user.keyboard("{End}");
  await screen.findByText("Block 19", { selector: ".suggestion-label" });
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(Math.abs(footer.getBoundingClientRect().top - footerRect.top)).toBeLessThan(1);

  await user.keyboard("{Enter}");
  await waitFor(() => expect(search.value).toContain("Block 19"));
});
