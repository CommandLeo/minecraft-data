import {
  conditionalLeaves,
  conditionalPathKey,
  filterConditionalFields,
  filterConditionalPaths,
  type ConditionalLeaf,
} from "#lib/conditional.ts";
import type { Row } from "#lib/data-types.ts";
import { evaluateQuery, type QueryContext } from "#lib/query/evaluate.ts";
import type { QueryNode } from "#lib/query/types.ts";

// Real datasets peak at a few dozen compatible states per row; this only guards future data.
const MAX_COMBINATIONS = 4096;

const HORIZONTAL_FACING = new Set(["north", "east", "south", "west"]);
const HORIZONTAL_AXIS = new Set(["x", "z"]);

function stateValues(name: string, value: string): Set<string> {
  if (name === "facing" && value === "sideways") return HORIZONTAL_FACING;
  if (name === "axis" && value === "horizontal") return HORIZONTAL_AXIS;
  if (name === "axis" && value === "vertical") return new Set(["y"]);
  return new Set([value]);
}

interface Assignment {
  name: string;
  previous: Set<string> | undefined;
}

function restoreAssignments(assignments: Map<string, Set<string>>, added: Assignment[]): void {
  for (let index = added.length - 1; index >= 0; index -= 1) {
    const { name, previous } = added[index]!;
    if (previous) assignments.set(name, previous);
    else assignments.delete(name);
  }
}

interface FieldLeaves {
  key: string;
  value: unknown;
  leaves: ConditionalLeaf[];
}

interface RowStates {
  signature: string;
  groups: FieldLeaves[];
  assignments: ConditionalLeaf[][];
  overflow: boolean;
}

// Compatible states depend only on the row, so every query on it reuses this enumeration.
const rowStates = new WeakMap<Row, RowStates>();

function collectGroups(row: Row, keys: readonly string[]): FieldLeaves[] {
  const groups: FieldLeaves[] = [];
  for (const key of keys) {
    const value = row[key];
    if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
    const leaves = conditionalLeaves(value);
    if (leaves.length > 0) groups.push({ key, value, leaves });
  }
  // Trying the smallest fields first keeps the search shallow.
  return groups.toSorted((left, right) => left.leaves.length - right.leaves.length);
}

/** Every combination of conditional leaves that can describe one real state of the row. */
function buildRowStates(row: Row, keys: readonly string[]): RowStates {
  const groups = collectGroups(row, keys);
  const assignments: ConditionalLeaf[][] = [];
  const chosen: ConditionalLeaf[] = [];
  const state = new Map<string, Set<string>>();
  let overflow = false;

  const walk = (index: number): void => {
    if (overflow) return;
    if (index === groups.length) {
      assignments.push([...chosen]);
      if (assignments.length > MAX_COMBINATIONS) overflow = true;
      return;
    }

    const group = groups[index]!;
    for (const leaf of group.leaves) {
      const added: Assignment[] = [];
      let compatible = true;
      for (const segment of leaf.path) {
        const separator = segment.indexOf("=");
        if (separator <= 0) continue;
        const name = segment.slice(0, separator);
        const allowed = stateValues(name, segment.slice(separator + 1));
        const current = state.get(name);
        if (current === undefined) {
          state.set(name, allowed);
          added.push({ name, previous: undefined });
          continue;
        }

        const intersection = new Set([...current].filter(value => allowed.has(value)));
        if (intersection.size === 0) {
          compatible = false;
          break;
        }
        state.set(name, intersection);
        added.push({ name, previous: current });
      }

      if (compatible) {
        chosen.push(leaf);
        walk(index + 1);
        chosen.pop();
      }
      restoreAssignments(state, added);
      if (overflow) return;
    }
  };

  walk(0);
  return { signature: keys.join("\u0000"), groups, assignments: overflow ? [] : assignments, overflow };
}

/**
 * Returns the row reduced to the conditional leaves that belong to at least one
 * state satisfying the query, or null when no single state satisfies it.
 */
export function stateMatchedRow(row: Row, keys: Iterable<string>, ast: QueryNode, context?: QueryContext): Row | null {
  const keyList = [...keys];
  const signature = keyList.join("\u0000");
  let states = rowStates.get(row);
  if (!states || states.signature !== signature) {
    states = buildRowStates(row, keyList);
    rowStates.set(row, states);
  }

  const { groups } = states;
  if (groups.length === 0) return evaluateQuery(ast, row, context) ? row : null;

  if (states.overflow) {
    // shortcut: per-field pruning is weaker but bounded if a future dataset explodes.
    const filtered = filterConditionalFields(
      row,
      groups.map(group => group.key),
      (key, leaf) => evaluateQuery(ast, { ...row, [key]: leaf }, context),
    );
    return evaluateQuery(ast, row, context) ? filtered : null;
  }

  const comboRow: Row = { ...row };
  const kept = new Map<string, Set<string>>();
  let satisfied = false;

  for (const leaves of states.assignments) {
    for (let index = 0; index < groups.length; index += 1) {
      comboRow[groups[index]!.key] = leaves[index]!.value;
    }
    if (!evaluateQuery(ast, comboRow, context)) continue;

    satisfied = true;
    for (let index = 0; index < groups.length; index += 1) {
      const { key } = groups[index]!;
      let paths = kept.get(key);
      if (!paths) {
        paths = new Set();
        kept.set(key, paths);
      }
      paths.add(conditionalPathKey(leaves[index]!.path));
    }
  }

  if (!satisfied) return null;

  const next: Row = { ...row };
  for (const group of groups) {
    const paths = kept.get(group.key);
    const filtered = paths
      ? filterConditionalPaths(group.value, path => paths.has(conditionalPathKey(path)))
      : undefined;
    if (filtered === undefined) delete next[group.key];
    else next[group.key] = filtered;
  }
  return next;
}
