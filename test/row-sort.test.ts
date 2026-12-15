import { expect, test } from "vitest";

import type { FieldInfo, Row } from "#lib/data-types.ts";
import { compareRangeRows, compareRows, nextTableSort, sortTableRows } from "#lib/row-sort.ts";

const row = (id: string, health?: unknown): { original: Row } => ({ original: { id, health } });

test("ranges sort by their lower then upper bound", () => {
  const rows = [row("dragon", [[40, 100]]), row("horse", [[15, 30]]), row("allay", 20), row("bat", 6)];
  const sorted = rows.toSorted((left, right) => compareRangeRows(left, right, "health"));
  expect(sorted.map(item => item.original.id)).toEqual(["bat", "horse", "allay", "dragon"]);
});

test("sorting compares numbers and puts missing values last", () => {
  const rows = [row("b", 2), row("a", 1), row("c", undefined)];
  const sorted = rows.toSorted((left, right) => compareRows(left, right, "health"));
  expect(sorted.map(item => item.original.id)).toEqual(["a", "b", "c"]);
});

const fields: FieldInfo[] = [
  { key: "name", label: "Name", group: "Identity", kind: "string", nullable: false },
  { key: "health", label: "Health", group: "Combat", kind: "number", range: true, nullable: true },
];

test("header sorting cycles ascending, descending, then unsorted", () => {
  expect(nextTableSort(null, "name")).toEqual({ id: "name", desc: false });
  expect(nextTableSort({ id: "name", desc: false }, "name")).toEqual({ id: "name", desc: true });
  expect(nextTableSort({ id: "name", desc: true }, "name")).toBe(null);
  expect(nextTableSort({ id: "name", desc: true }, "health")).toEqual({ id: "health", desc: false });
});

test("table sorting keeps missing values last in both directions", () => {
  const rows: Row[] = [
    { id: "b", name: "B", health: 2 },
    { id: "a", name: "A", health: 1 },
    { id: "c", name: "C" },
  ];
  expect(sortTableRows(rows, { id: "health", desc: false }, fields).map(rowItem => rowItem.id)).toEqual([
    "a",
    "b",
    "c",
  ]);
  expect(sortTableRows(rows, { id: "health", desc: true }, fields).map(rowItem => rowItem.id)).toEqual(["b", "a", "c"]);
  expect(sortTableRows(rows, null, fields).map(rowItem => rowItem.id)).toEqual(["b", "a", "c"]);
});
