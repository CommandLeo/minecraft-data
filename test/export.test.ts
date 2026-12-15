import { expect, test } from "vitest";

import type { FieldInfo, Row } from "#lib/data-types.ts";
import { exportRow, exportRows } from "#lib/export.ts";

const fields: FieldInfo[] = [
  { key: "name", label: "Name", group: "Identity", kind: "string", nullable: false },
  { key: "light", label: "Light", group: "Visual", kind: "mixed", nullable: false },
  { key: "tags", label: "Tags", group: "Tags", kind: "array", nullable: false },
  { key: "tier", label: "Tier", group: "Tools", kind: "string", nullable: true },
];

const row: Row = {
  id: "lantern",
  rowKey: "row:lantern",
  family: { label: "Lanterns", members: [] },
  name: "Lantern",
  light: { lit: 15, unlit: 0 },
  tags: ["decor"],
  internalOnly: true,
};

test("export keeps only the visible fields", () => {
  expect(exportRow(row, fields)).toEqual({
    name: "Lantern",
    light: { lit: 15, unlit: 0 },
    tags: ["decor"],
  });
});

test("export preserves arrays and conditional maps as JSON values", () => {
  const exported = exportRow(row, fields);
  expect(structuredClone(exported)).toEqual(exported);
});

const family: Row = {
  id: ["lantern_a", "lantern_b"],
  rowKey: "family:lantern",
  name: "Lantern",
  family: {
    label: "Lantern",
    members: [
      { id: "lantern_a", name: "A" },
      { id: "lantern_b", name: "B" },
    ],
  },
};

const flat = new Map<string, Row>([
  ["lantern_a", { id: "lantern_a", name: "A", light: { lit: 15 } }],
  ["lantern_b", { id: "lantern_b", name: "B", light: { lit: 0 } }],
]);

test("export expands a family into its members", () => {
  expect(exportRows([family], fields, { filter: item => item, byId: flat })).toEqual([
    { name: "A", light: { lit: 15 } },
    { name: "B", light: { lit: 0 } },
  ]);
});

test("export matches a family label but keeps member names", () => {
  const lampFamily: Row = {
    id: ["lamp_a", "lamp_b"],
    rowKey: "family:lamp",
    name: "Lamp",
    family: {
      label: "Lamp",
      members: [
        { id: "lamp_a", name: "Lamp A" },
        { id: "lamp_b", name: "Lamp B" },
      ],
    },
  };
  const lampFlat = new Map<string, Row>([
    ["lamp_a", { id: "lamp_a", name: "Lamp A", light: 15 }],
    ["lamp_b", { id: "lamp_b", name: "Lamp B", light: 0 }],
  ]);

  const exported = exportRows([lampFamily], fields, {
    filter: item => item,
    byId: lampFlat,
    memberFilter: (_row, member) => member.id === "lamp_a",
    prune: item => (item.name === "Lamp" ? item : null),
  });

  expect(exported).toEqual([{ name: "Lamp A", light: 15 }]);
});

test("export honours the member filter and the pruned state", () => {
  const exported = exportRows([family], fields, {
    filter: item => item,
    byId: flat,
    memberFilter: (_row, member) => member.id === "lantern_a",
    prune: item => ((item.light as { lit: number }).lit === 15 ? item : null),
  });

  expect(exported).toEqual([{ name: "A", light: { lit: 15 } }]);
});
