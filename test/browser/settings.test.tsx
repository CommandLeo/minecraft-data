import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";

import { SettingsProvider, useSettings } from "#hooks/useSettings.tsx";

const STORAGE_KEY = "mcd:settings";

function Toggle() {
  const { settings, update } = useSettings();
  return <button onClick={() => update({ fillCellBackground: !settings.fillCellBackground })}>toggle</button>;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

test("settings reach storage only after a change", async () => {
  localStorage.clear();
  render(
    <SettingsProvider>
      <Toggle />
    </SettingsProvider>,
  );
  expect(localStorage.getItem(STORAGE_KEY)).toBe(null);

  await userEvent.setup().click(screen.getByRole("button", { name: "toggle" }));
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).fillCellBackground).toBe(true);
});
