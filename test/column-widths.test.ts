import { expect, test } from "vitest";

import {
  conditionalWidthsByField,
  ENTITY_NAME_MAX_CH,
  measureColumnWidths,
  measureColumnWidthsCached,
} from "#lib/column-widths.ts";
import type { FieldInfo, Row } from "#lib/data-types.ts";
import { rangeLabel } from "#lib/range.ts";
import type { TableMetrics } from "#lib/table-metrics.ts";

const measure = (text: string) => text.length * 8;
const ch = 8;

// Arbitrary values: these tests cover the arithmetic, not the CSS defaults.
const metrics: TableMetrics = {
  fontSize: 12.5,
  fontFamily: "sans-serif",
  rowHeight: 33,
  cellPadX: 10,
  cellBorder: 1,
  subcellPadX: 8,
  subcellBorder: 1,
  boolMinWidth: 34,
  boolPadX: 6,
  mapDotSize: 9,
  familyIcon: 20,
  blockEmoji: 20,
  headerOverhead: 58,
};
const cellPadding = metrics.cellPadX * 2 + metrics.cellBorder;
const subcellPadding = metrics.subcellPadX * 2 + metrics.subcellBorder;

const fields: FieldInfo[] = [
  { key: "id", label: "ID", group: "Identity", kind: "string", nullable: false },
  { key: "name", label: "Name", group: "Identity", kind: "string", nullable: false },
  { key: "count", label: "Count", group: "Other", kind: "number", nullable: false },
  { key: "tags", label: "Tags", group: "Other", kind: "array", nullable: false },
  { key: "state", label: "State", group: "Other", kind: "mixed", nullable: false },
];

const base = {
  id: "stone",
  name: "Stone",
  count: 1,
  tags: ["building"],
  state: { "lit=true": 15, "lit=false": 0 },
};

test("number arrays reserve a cell per value", () => {
  const arrayFields: FieldInfo[] = [{ key: "dims", label: "Dims", group: "Other", kind: "array", nullable: false }];
  const [width] = measureColumnWidths(
    arrayFields,
    [{ id: "test", dims: [1, 2, 3, 4, 5, 6, 7, 8, 9, 1] }],
    measure,
    ch,
    metrics,
  );
  // Ten one-character cells with their padding, plus the column buffer.
  expect(width).toBe(10 * (ch + subcellPadding) + 4);
});

test("text arrays reserve the widest item because they stack vertically", () => {
  const arrayFields: FieldInfo[] = [{ key: "tags", label: "Tags", group: "Other", kind: "array", nullable: false }];
  const [width] = measureColumnWidths(
    arrayFields,
    [{ id: "test", tags: ["short", "longest-tag"] }],
    measure,
    ch,
    metrics,
  );
  // "longest-tag" plus one array cell's padding, plus the column buffer.
  expect(width).toBe(11 * ch + subcellPadding + 4);
});

test("a range reserves the width of its label, not one cell per bound", () => {
  const rangeFields: FieldInfo[] = [
    { key: "health", label: "HP", group: "Combat", kind: "number", range: true, nullable: false },
  ];
  const [width] = measureColumnWidths(rangeFields, [{ id: "test", health: [[111, 999]] }], measure, ch, metrics);
  // "111–999" plus cell padding, plus the column buffer; the header is narrower.
  expect(width).toBe(measure(rangeLabel([[111, 999]])) + cellPadding + 4);
});

test("id-like values are measured by their label", () => {
  const field: FieldInfo = { key: "mapColor", label: "Color", group: "Visual", kind: "mixed", nullable: false };
  const rows: Row[] = [{ id: "x", mapColor: "color_light_gray" }];
  const [width] = measureColumnWidths([field], rows, measure, ch, metrics);

  expect(width).toBe(measure("Light Gray") + metrics.mapDotSize + cellPadding + 4);
});

test("conditional id-like values are measured by their label", () => {
  const field: FieldInfo = {
    key: "mapColor",
    label: "Color",
    group: "Visual",
    kind: "mixed",
    nullable: false,
    conditional: true,
  };
  const rows: Row[] = [{ id: "x", mapColor: { "waterlogged=true": "color_light_gray" } }];
  const [width] = measureColumnWidths([field], rows, measure, ch, metrics);

  expect(width).toBe(
    measure("waterlogged=true") + subcellPadding + measure("Light Gray") + metrics.mapDotSize + subcellPadding + 12 + 4,
  );
});

test("conditional condition widths are measured per row", () => {
  const stateFields: FieldInfo[] = [{ key: "state", label: "State", group: "Other", kind: "mixed", nullable: false }];
  const rows: Row[] = [
    { id: "a", state: { "lit=true": 15 } },
    { id: "b", state: { "lit=false": 0, "mode=fast": 2 } },
  ];
  const widths = conditionalWidthsByField(stateFields, rows, measure, metrics, "k", "m");

  expect(widths.state!.get(rows[0]!)?.conditions).toEqual([measure("lit=true") + subcellPadding]);
  // Both conditions in row b share the first column, so it takes the wider text.
  expect(widths.state!.get(rows[1]!)?.conditions).toEqual([measure("lit=false") + subcellPadding]);
});

test("conditional column width takes the widest row, not independent condition and value maxima", () => {
  const field: FieldInfo = {
    key: "state",
    label: "State",
    group: "Other",
    kind: "mixed",
    nullable: false,
    conditional: true,
  };
  const rows: Row[] = [
    { id: "a", state: { "mode=a": { "detail=very-long": "tiny" } } },
    { id: "b", state: { "mode=b": { "detail=x": "a much longer value" } } },
  ];
  const [width] = measureColumnWidths([field], rows, measure, ch, metrics);

  // Row b is the wider cell: its own conditions plus its own value, rather than the
  // widest condition from row a ("detail=very-long") added to row b's value.
  expect(width).toBe(
    measure("mode=b") +
      subcellPadding +
      measure("detail=x") +
      subcellPadding +
      measure("a much longer value") +
      subcellPadding +
      12 +
      4,
  );
});

test("per-row conditional value widths hug each row's own widest value", () => {
  const stateFields: FieldInfo[] = [{ key: "state", label: "State", group: "Other", kind: "mixed", nullable: false }];
  const scalar: Row = { id: "a", state: { "lit=true": 15 } };
  const array: Row = { id: "b", state: { "lit=false": [15, 999] } };
  const widths = conditionalWidthsByField(stateFields, [scalar, array], measure, metrics, "k", "m");

  expect(widths.state!.get(array)!.value).toBeGreaterThan(widths.state!.get(scalar)!.value);
  // A row without a conditional value is absent rather than zero-width.
  expect(widths.state!.has({ id: "c", state: null })).toBe(false);
});

test("family names reserve room for the info icon", () => {
  const nameField: FieldInfo = { key: "name", label: "Name", group: "Identity", kind: "string", nullable: false };
  const plain: Row[] = [{ id: "x", name: "End Stone Bricks" }];
  const family: Row[] = [
    {
      id: ["x"],
      rowKey: "family:test",
      name: "End Stone Bricks",
      family: { label: "Test", members: [{ id: "x", name: "End Stone Bricks" }] },
    },
  ];

  // A wider cap keeps both names below the cap so the icon slot is the only difference.
  const [plainWidth] = measureColumnWidths([nameField], plain, measure, ch, metrics, 24);
  const [familyWidth] = measureColumnWidths([nameField], family, measure, ch, metrics, 24);
  expect(familyWidth! - plainWidth!).toBe(metrics.familyIcon);
});

test("block names reserve the emoji slot, with or without an emoji", () => {
  const plain: FieldInfo = { key: "name", label: "Name", group: "Identity", kind: "string", nullable: false };
  const emoji: FieldInfo = { ...plain, emoji: true };
  const rows: Row[] = [{ id: "x", name: "End Stone Bricks" }];

  // A wider cap keeps both names below the cap so the emoji slot is the only difference.
  const [plainWidth] = measureColumnWidths([plain], rows, measure, ch, metrics, 24);
  const [emojiWidth] = measureColumnWidths([emoji], rows, measure, ch, metrics, 24);
  expect(emojiWidth! - plainWidth!).toBe(metrics.blockEmoji);
});

test("shared family values reserve a variant column only when names render", () => {
  const field: FieldInfo = { key: "friction", label: "Friction", group: "Other", kind: "number", nullable: false };
  const row: Row = {
    id: ["x"],
    rowKey: "family:test",
    name: "Test",
    family: { label: "Test", members: [{ id: "x", name: "A Stairs" }], variantFields: [] },
    friction: 0.6,
  };

  const [compactWidth] = measureColumnWidths([field], [row], measure, ch, metrics);
  // "0.6" plus cell padding is narrower than the header, so the header wins.
  expect(compactWidth).toBe(measure(field.label) + metrics.headerOverhead + 4);

  const filtered: Row = { ...row, family: { ...row.family!, filtered: true } };
  const [filteredWidth] = measureColumnWidths([field], [filtered], measure, ch, metrics);
  // "A Stairs" plus its padding, "0.6" plus cell padding, and the column buffer.
  expect(filteredWidth).toBe(8 * ch + subcellPadding + 3 * ch + cellPadding + 4);
});

test("shared family values reserve name width when a member filter shows names", () => {
  const field: FieldInfo = { key: "friction", label: "Friction", group: "Other", kind: "number", nullable: false };
  const row: Row = {
    id: ["x"],
    rowKey: "family:test",
    name: "Test",
    family: {
      label: "Test",
      members: [
        { id: "x", name: "A Stairs" },
        { id: "y", name: "A Much Longer Name" },
      ],
      variantFields: [],
    },
    friction: 0.6,
  };
  const key = "12.5px sans|true";

  const [compactWidth] = measureColumnWidthsCached([field], [row], measure, ch, key, metrics);
  const [allWidth] = measureColumnWidthsCached([field], [row], measure, ch, key, metrics, () => true);
  const [filteredWidth] = measureColumnWidthsCached(
    [field],
    [row],
    measure,
    ch,
    key,
    metrics,
    (_row, member) => member.name === "A Stairs",
  );

  expect(allWidth).toBe(compactWidth);
  // Only the visible member's name is reserved, not the longer hidden one.
  expect(filteredWidth).toBe(8 * ch + subcellPadding + 3 * ch + cellPadding + 4);
  // Both measurements stay cached per row.
  expect(measureColumnWidthsCached([field], [row], measure, ch, key, metrics)[0]).toBe(compactWidth);
});

test("header units do not reserve column width", () => {
  const plain: FieldInfo = { key: "count", label: "Count", group: "Other", kind: "number", nullable: false };
  const withUnit: FieldInfo = { ...plain, unit: "ticks" };
  const [plainWidth] = measureColumnWidths([plain], [], measure, ch, metrics);
  const [unitWidth] = measureColumnWidths([withUnit], [], measure, ch, metrics);
  expect(unitWidth).toBe(plainWidth);
});

test("column widths are cached per field until the key changes", () => {
  const rows = [base];
  let calls = 0;
  const counting = (text: string) => {
    calls += 1;
    return measure(text);
  };
  const key = "12.5px sans|true";

  const first = measureColumnWidthsCached(fields, rows, counting, ch, key, metrics);
  const afterFirst = calls;

  expect(measureColumnWidthsCached([fields[2]!], rows, counting, ch, key, metrics)).toEqual([first[2]!]);
  expect(calls).toBe(afterFirst);

  expect(measureColumnWidthsCached(fields, rows, counting, ch, "12.5px serif|true", metrics)).toEqual(
    measureColumnWidths(fields, rows, measure, ch, metrics),
  );
  expect(calls > afterFirst).toBeTruthy();

  // Metrics come from CSS, so a different measurement must not reuse the cached widths.
  const wider = { ...metrics, cellPadX: metrics.cellPadX + 10 };
  expect(measureColumnWidthsCached(fields, rows, counting, ch, key, wider)[0]).toBeGreaterThan(first[0]!);
});

test("widths are cached per row across filtered row sets", () => {
  const first = base;
  const second = { ...base, id: "water", name: "Water", count: 2 };
  let calls = 0;
  const counting = (text: string) => {
    calls += 1;
    return measure(text);
  };
  const key = "12.5px sans|true";

  measureColumnWidthsCached(fields, [first], counting, ch, key, metrics);
  const afterFirst = calls;
  measureColumnWidthsCached(fields, [first, second], counting, ch, key, metrics);
  expect(calls).toBeGreaterThan(afterFirst);

  const afterSecond = calls;
  measureColumnWidthsCached(fields, [first], counting, ch, key, metrics);
  expect(calls).toBe(afterSecond);
});

test("conditional fields are not capped like plain text", () => {
  const plain: FieldInfo = { key: "state", label: "State", group: "Other", kind: "number", nullable: false };
  const conditional: FieldInfo = { ...plain, conditional: true };
  const rows: Row[] = [
    {
      id: "test",
      state: {
        "facing=north,waterlogged=false": {
          "type=top,powered=true": { "lit=true,axis=x": "a very long conditional value" },
        },
      },
    },
  ];

  const [plainWidth] = measureColumnWidths([plain], rows, measure, ch, metrics);
  const [conditionalWidth] = measureColumnWidths([conditional], rows, measure, ch, metrics);
  expect(conditionalWidth!).toBeGreaterThan(plainWidth!);
});

test("entity names use a narrower cap than blocks and items", () => {
  const nameField: FieldInfo = { key: "name", label: "Name", group: "Identity", kind: "string", nullable: false };
  const rows: Row[] = [{ id: "minecart", name: "Minecart with Monster Spawner" }];

  const [defaultWidth] = measureColumnWidths([nameField], rows, measure, ch, metrics);
  const [entityWidth] = measureColumnWidths([nameField], rows, measure, ch, metrics, ENTITY_NAME_MAX_CH);

  expect(defaultWidth).toBe(21 * ch + 4);
  expect(entityWidth).toBe(ENTITY_NAME_MAX_CH * ch + 4);
});

test("decorated values reserve an icon slot", () => {
  const iconField: FieldInfo = {
    key: "preferredToolType",
    label: "T",
    group: "Tools",
    kind: "string",
    nullable: false,
  };
  const plainField: FieldInfo = { ...iconField, key: "soundType" };
  const rows: Row[] = [{ id: "stone", preferredToolType: "pickaxe", soundType: "pickaxe" }];

  const [iconWidth] = measureColumnWidths([iconField], rows, measure, ch, metrics);
  const [plainWidth] = measureColumnWidths([plainField], rows, measure, ch, metrics);
  expect(iconWidth! - plainWidth!).toBe(metrics.blockEmoji);
});

test("id arrays reserve an icon slot per entry", () => {
  const iconField: FieldInfo = { key: "repairItems", label: "R", group: "Equipment", kind: "array", nullable: false };
  const plainField: FieldInfo = { ...iconField, key: "blockTags" };
  const rows: Row[] = [{ id: "shield", repairItems: ["diamond", "iron_ingot"], blockTags: ["diamond", "iron_ingot"] }];

  const [iconWidth] = measureColumnWidths([iconField], rows, measure, ch, metrics);
  const [plainWidth] = measureColumnWidths([plainField], rows, measure, ch, metrics);
  expect(iconWidth! - plainWidth!).toBe(2 * metrics.blockEmoji);
});

test("conditional id arrays reserve an icon slot per entry", () => {
  const iconField: FieldInfo = {
    key: "hazardImmunities",
    label: "H",
    group: "Spawning",
    kind: "mixed",
    nullable: false,
    conditional: true,
  };
  const plainField: FieldInfo = { ...iconField, key: "blockTags" };
  const value = { "variant=a": ["powder_snow", "wither_rose"] };
  const rows: Row[] = [{ id: "fox", hazardImmunities: value, blockTags: value }];

  const [iconWidth] = measureColumnWidths([iconField], rows, measure, ch, metrics);
  const [plainWidth] = measureColumnWidths([plainField], rows, measure, ch, metrics);
  expect(iconWidth! - plainWidth!).toBe(2 * metrics.blockEmoji);
});

test("column widths cover the widest row in the dataset", () => {
  const narrow = measureColumnWidths(fields, [base], measure, ch, metrics);
  const wide = measureColumnWidths(
    fields,
    [
      base,
      {
        id: "glowstone",
        name: "A very very very very very long block name",
        count: 3600000.8,
        tags: ["mineable/pickaxe", "light", "extra"],
        state: { "lit=true": 15, "lit=false": 0 },
      },
    ],
    measure,
    ch,
    metrics,
  );

  expect(wide.length).toBe(fields.length);
  for (let index = 0; index < wide.length; index++) {
    expect(wide[index]! >= narrow[index]!).toBeTruthy();
  }
  // The long name is capped at 21ch, plus the pixel buffer.
  expect(wide[1]).toBe(21 * ch + 4);
  // Conditional values are content-sized: one condition column per depth.
  expect(wide[4]).toBe(measure("lit=false") + subcellPadding + (measure("15") + subcellPadding) + 12 + 4);
});
