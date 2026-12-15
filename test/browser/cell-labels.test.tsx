import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";

import { ConditionLabel, MapColor, ValueWithIcon } from "../../src/components/CellParts.tsx";

afterEach(cleanup);

test("conditions are tinted only for boolean values", () => {
  const { container } = render(
    <>
      <ConditionLabel condition="waterlogged=true" />
      <ConditionLabel condition="open=false" />
      <ConditionLabel condition="facing=north" />
      <ConditionLabel condition="default" />
    </>,
  );
  const labels = [...container.querySelectorAll(".conditional-condition")];
  expect(labels.map(label => label.textContent)).toEqual(["waterlogged=true", "open=false", "facing=north", "default"]);
  const bools = [...container.querySelectorAll(".condition-bool")];
  expect(bools.map(label => [label.textContent, label.getAttribute("data-bool")])).toEqual([
    ["true", "true"],
    ["false", "false"],
  ]);
});

test("id-like values render their label", () => {
  const { container } = render(<ValueWithIcon value="wet_grass" fieldKey="soundType" />);
  expect(container.textContent).toBe("Wet Grass");
});

test("map colors render their label but look up the raw value", () => {
  const { container } = render(<MapColor value="color_light_gray" mapColors={{ color_light_gray: "#abc" }} />);
  expect(container.textContent).toBe("Light Gray");
  expect(container.querySelector(".map-color-dot")).not.toBe(null);
});
