import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { ClientThemeProvider } from "@wrksz/themes/client";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";

import "#styles/index.css";
import { ColumnPicker } from "#components/ColumnPicker.tsx";
import type { FieldInfo } from "#lib/data-types.ts";

const fields: FieldInfo[] = [
  { key: "name", label: "Name", group: "Identity", kind: "string", nullable: false },
  {
    key: "destroyTime",
    label: "Destroy time",
    group: "Physics",
    kind: "number",
    nullable: false,
    description: "Seconds to break the block.",
  },
];

afterEach(() => {
  cleanup();
  window.scrollTo(0, 0);
});

test("the help trigger follows the checkbox in the tab order and never toggles it", async () => {
  const onChange = vi.fn();
  render(
    <ClientThemeProvider>
      <ColumnPicker
        fields={fields}
        visibility={{ name: true, destroyTime: true }}
        auto={false}
        onChange={onChange}
        onShowAll={() => {}}
        onAuto={() => {}}
        onReset={() => {}}
      />
    </ClientThemeProvider>,
  );

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /Properties/ }));

  const checkbox = await screen.findByRole("checkbox", { name: "Destroy time" });
  const help = document.querySelector<HTMLElement>(".checkbox-help");
  expect(help).not.toBe(null);

  checkbox.focus();
  await user.tab();
  expect(document.activeElement).toBe(help);

  await user.click(help!);
  expect(onChange).not.toHaveBeenCalled();
});

test("the property search tolerates typos", async () => {
  render(
    <ClientThemeProvider>
      <ColumnPicker
        fields={fields}
        visibility={{ name: true, destroyTime: true }}
        auto={false}
        onChange={() => {}}
        onShowAll={() => {}}
        onAuto={() => {}}
        onReset={() => {}}
      />
    </ClientThemeProvider>,
  );

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /Properties/ }));
  const input = await screen.findByRole("searchbox", { name: "Find a property" });
  await user.type(input, "destry");

  await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Destroy time" })).not.toBe(null));
  expect(screen.queryByRole("checkbox", { name: "Name" })).toBe(null);
});

test("focusing a property below the menu fold does not scroll the page", async () => {
  const manyFields: FieldInfo[] = [
    fields[0]!,
    ...Array.from({ length: 30 }, (_, index) => ({
      key: `field_${index}`,
      label: `Field ${String(index)}`,
      group: "Test",
      kind: "string" as const,
      nullable: false,
    })),
  ];
  render(
    <ClientThemeProvider>
      <ColumnPicker
        fields={manyFields}
        visibility={Object.fromEntries(manyFields.map(field => [field.key, true]))}
        auto={false}
        onChange={() => {}}
        onShowAll={() => {}}
        onAuto={() => {}}
        onReset={() => {}}
      />
      <div style={{ height: 4000 }} />
    </ClientThemeProvider>,
  );

  await userEvent.setup().click(screen.getByRole("button", { name: /Properties/ }));
  const checkbox = await screen.findByRole("checkbox", { name: "Field 29" });
  checkbox.focus();

  expect(window.scrollY).toBe(0);
});

test("the open menu scrolls with the page and adds no height", async () => {
  render(
    <>
      <ColumnPicker
        fields={fields}
        visibility={{ name: true, destroyTime: true }}
        auto={false}
        onChange={() => {}}
        onShowAll={() => {}}
        onAuto={() => {}}
        onReset={() => {}}
      />
      <div style={{ height: 2000 }} />
    </>,
  );

  const heightBefore = document.documentElement.scrollHeight;
  await userEvent.setup().click(screen.getByRole("button", { name: /Properties/ }));
  const positioner = document.querySelector<HTMLElement>(".popover-positioner")!;
  await waitFor(() => expect(positioner.style.getPropertyValue("--y")).not.toBe(""));

  expect(document.documentElement.scrollHeight).toBe(heightBefore);
  const top = positioner.getBoundingClientRect().top;

  window.scrollTo(0, 400);
  await new Promise(resolve => setTimeout(resolve, 100));

  expect(Math.round(positioner.getBoundingClientRect().top)).toBe(Math.round(top - window.scrollY));
});
