import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { ClientThemeProvider } from "@wrksz/themes/client";
import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";

import "#styles/index.css";
import { FilterPopover } from "#components/FilterPopover.tsx";
import type { Dataset, FieldInfo } from "#lib/data-types.ts";

const field: FieldInfo = {
  key: "name",
  label: "Name",
  group: "Identity",
  kind: "string",
  nullable: false,
};

const dataset: Dataset = {
  name: "blocks",
  version: "26.3",
  rows: [],
  fields: [field],
  facets: new Map([
    [
      "name",
      {
        values: [
          { key: "s:Stone", value: "Stone", label: "Stone", count: 1 },
          { key: "s:Water", value: "Water", label: "Water", count: 1 },
        ],
      },
    ],
  ]),
  mapColors: {},
  emojis: {},
  tagBlocks: new Map(),
};

afterEach(cleanup);

test("the value search finds raw ids when the label differs", async () => {
  const mapField: FieldInfo = {
    key: "mapColor",
    label: "Map color",
    group: "Visual",
    kind: "string",
    nullable: false,
  };
  const mapDataset: Dataset = {
    ...dataset,
    fields: [mapField],
    facets: new Map([
      [
        "mapColor",
        {
          values: [
            { key: "s:color_light_gray", value: "color_light_gray", label: "Light Gray", count: 1 },
            { key: "s:color_orange", value: "color_orange", label: "Orange", count: 1 },
          ],
        },
      ],
    ]),
  };
  render(
    <ClientThemeProvider>
      <FilterPopover dataset={mapDataset} field={mapField} filter={undefined} onChange={() => {}} />
    </ClientThemeProvider>,
  );

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /Filter Map color/ }));
  const input = await screen.findByRole("searchbox", { name: "Find Map color values" });
  await user.type(input, "color_light");

  await waitFor(() => expect(screen.queryByRole("checkbox", { name: /Light Gray/ })).not.toBe(null));
  expect(screen.queryByRole("checkbox", { name: /Orange/ })).toBe(null);
});

test("the value search tolerates typos", async () => {
  render(
    <ClientThemeProvider>
      <FilterPopover dataset={dataset} field={field} filter={undefined} onChange={() => {}} />
    </ClientThemeProvider>,
  );

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /Filter Name/ }));
  const input = await screen.findByRole("searchbox", { name: "Find Name values" });
  await user.type(input, "Stome");

  await waitFor(() => expect(screen.queryByRole("checkbox", { name: /Stone/ })).not.toBe(null));
  expect(screen.queryByRole("checkbox", { name: /Water/ })).toBe(null);
});
