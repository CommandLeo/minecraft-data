import { DATASETS } from "#data/fields.ts";
import type { Dataset, FieldInfo } from "#lib/data-types.ts";
import { BLANK_KEY, getFacet } from "#lib/facets.ts";
import { groupFields } from "#lib/fields.ts";
import { formatQueryValue } from "#lib/query/syntax.ts";

const MAX_LISTED_VALUES = 10;

/** Identity and placement values are covered by free text and the block-support section instead. */
const UNLISTED_FIELDS = new Set(["name", "id", "placementConditions"]);

/** A Markdown reference an LLM can use to write a query for this dataset. */
export function buildSearchHelpText(dataset: Dataset, examples: readonly string[]): string {
  const { name, version, fields } = dataset;
  const sections = [
    `# Minecraft Data query syntax: ${DATASETS[name].title} · Minecraft ${version}`,
    "## Syntax",
    [
      "A query is one or more comparisons combined with `AND`, `OR`, `NOT` and parentheses.",
      "",
      "- `<property> <operator> <value>` compares one property.",
      "- `~` means contains; on lists and conditional values it tests every element.",
      "- `IN [ ... ]` matches any listed value.",
      "- `= null` matches missing values; `!=` and `!~` also match missing values.",
      "- A property with several possible values matches if any value satisfies it; to require every value, exclude the opposite: `<property> >= 50 AND NOT <property> < 50`.",
      "- A bare boolean property means `true`.",
      "- Quote text and values that contain spaces.",
      "- Text that is not a comparison matches names and ids.",
    ].join("\n"),
    "## Operators",
    [
      "- Numbers: `=`, `!=`, `>`, `>=`, `<`, `<=`",
      "- Booleans: `=`, `!=`",
      "- Text and lists: `=`, `!=`, `~`, `!~`",
      "- Any property: `IN [ ... ]`",
    ].join("\n"),
  ];

  if (fields.some(field => field.key === "placementConditions")) {
    sections.push(
      "## Block support",
      [
        "The row is the supporter for `supports*` and the placed block for `canBePlaced*`; the value is a block id or tag, without the `minecraft:` prefix.",
        "",
        "- `supportsAbove <block>`, `supportsBelow <block>`, `supportsSide <block>`: the row can hold that block above it, below it, or on a side.",
        "- `canBePlacedAbove <block>`, `canBePlacedBelow <block>`, `canBePlacedSide <block>`: the row can be placed above, below, or on a side of that block.",
        "- `canAttachTo <block>`: blocks that can attach to that block.",
      ].join("\n"),
    );
  }

  if (examples.length > 0) {
    sections.push("## Examples", examples.map(example => `- \`${example}\``).join("\n"));
  }

  const groups = [...groupFields(fields)].map(([group, items]) =>
    [`### ${group}`, ...items.map(field => propertyLine(dataset, field))].join("\n"),
  );
  sections.push("## Properties", ...groups);

  return `${sections.join("\n\n")}\n`;
}

function propertyLine(dataset: Dataset, field: FieldInfo): string {
  const type = [field.kind === "array" ? "list" : field.kind];
  if (field.nullable) type.push("nullable");
  if (field.conditional) type.push("varies by state");
  if (field.range) type.push("numeric set/range");
  if (field.unit) type.push(`unit: ${field.unit}`);
  if (field.aliases?.length) type.push(`aliases: ${field.aliases.join(", ")}`);

  const description = field.description ? `: ${field.description}` : "";
  const line = `- **${field.key}** (${type.join("; ")})${description}`;
  const values = commonValues(dataset, field);
  return values.length > 0 ? `${line}\n  Common values: ${values.join(", ")}` : line;
}

/** The most frequent facet values, in query syntax; numbers are thresholds rather than choices. */
function commonValues(dataset: Dataset, field: FieldInfo): string[] {
  if (field.kind === "number" || field.kind === "boolean" || UNLISTED_FIELDS.has(field.key)) return [];
  const values = getFacet(dataset, field).values.filter(
    value => value.key !== BLANK_KEY && !value.ranges && value.value !== null,
  );
  if (values.length < 2) return [];

  const listed = values.toSorted((left, right) => right.count - left.count).slice(0, MAX_LISTED_VALUES);
  const labels = listed.map(value =>
    typeof value.value === "string" ? formatQueryValue(value.value) : String(value.value),
  );
  const remaining = values.length - listed.length;
  if (remaining > 0) labels.push(`and ${remaining} more`);
  return labels;
}
