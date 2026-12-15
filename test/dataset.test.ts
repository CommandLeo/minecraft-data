import { expect, test, vi } from "vitest";

import { loadDataset } from "#lib/dataset.ts";

test("the dataset cache keeps only a few versions", async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
    String(input).includes("/data/")
      ? new Response(JSON.stringify({ version: "test", fields: [], rows: [] }))
      : new Response("not found", { status: 404 }),
  );
  vi.stubGlobal("fetch", fetchMock);

  await Promise.all(
    ["v1", "v2", "v3", "v4", "v5"].map(version => loadDataset(version, "entities", `${version}/entities.json`)),
  );
  // v1 is the oldest and has been evicted.
  await loadDataset("v1", "entities", "v1/entities.json");

  const dataRequests = fetchMock.mock.calls.filter(([input]) => String(input).includes("/data/"));
  expect(dataRequests).toHaveLength(6);
  vi.unstubAllGlobals();
});

test("fields load in declaration order, with unknown keys last by key", async () => {
  const fields = [
    { key: "maxHealth", kind: "number", nullable: false },
    { key: "zzz", kind: "string", nullable: false },
    { key: "name", kind: "string", nullable: false },
    { key: "id", kind: "string", nullable: false },
    { key: "aaa", kind: "string", nullable: false },
    { key: "width", kind: "number", nullable: false },
  ];
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ version: "order-test", fields, rows: [] })));
  vi.stubGlobal("fetch", fetchMock);

  const dataset = await loadDataset("order-test", "entities", "order-test/entities.json");
  expect(dataset.fields.map(field => field.key)).toEqual(["name", "id", "width", "maxHealth", "aaa", "zzz"]);
  vi.unstubAllGlobals();
});

test("field descriptions come from the website's field metadata", async () => {
  const fields = [{ key: "destroyTime", kind: "number", nullable: false, description: "From the extractor." }];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ version: "description-test", fields, rows: [] }))),
  );

  const dataset = await loadDataset("description-test", "blocks", "description-test/blocks.json");
  expect(dataset.fields[0]?.description).toBe("Hardness in seconds; -1 means unbreakable.");
  vi.unstubAllGlobals();
});

test("declared literals stay beside the kind instead of widening it", async () => {
  const fields = [
    { key: "id", kind: "string", nullable: false },
    { key: "sticky", kind: "boolean", nullable: false, conditional: true, literals: ["partial"] },
  ];
  const rows = [
    { id: "slime_block", sticky: "partial" },
    { id: "stone", sticky: false },
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ version: "literal-test", fields, rows }))),
  );

  const dataset = await loadDataset("literal-test", "blocks", "literal-test/blocks.json");
  const sticky = dataset.fields.find(field => field.key === "sticky");
  expect(sticky?.kind).toBe("boolean");
  expect(sticky?.literals).toEqual(["partial"]);
  vi.unstubAllGlobals();
});

test("older data without literals infers the extra string values", async () => {
  const fields = [
    { key: "id", kind: "string", nullable: false },
    { key: "sticky", kind: "boolean", nullable: false, conditional: true },
    { key: "collisionSide", kind: "number", nullable: true, conditional: true },
    { key: "liquid", kind: "boolean", nullable: false },
  ];
  const rows = [
    { id: "bamboo", sticky: true, collisionSide: "locational", liquid: false },
    { id: "slime_block", sticky: "partial", collisionSide: 16, liquid: false },
    { id: "stone", sticky: false, collisionSide: 16, liquid: false },
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ version: "stale-literals-test", fields, rows }))),
  );

  const dataset = await loadDataset("stale-literals-test", "blocks", "stale-literals-test/blocks.json");
  const field = (key: string) => dataset.fields.find(item => item.key === key);
  expect(field("sticky")).toMatchObject({ kind: "boolean", literals: ["partial"] });
  expect(field("collisionSide")).toMatchObject({ kind: "number", literals: ["locational"] });
  expect(field("liquid")?.literals).toBe(undefined);
  vi.unstubAllGlobals();
});
