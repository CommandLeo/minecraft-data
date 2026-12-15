import type { PlacementRelation } from "minecraft-data-extractor";

import { placementVariantEntries } from "#lib/placement.ts";
import { SUPPORT_TERMS, walkQuery, type QueryNode, type RowLike, type SupportTerm } from "#lib/query/types.ts";
import { propertyValueLabel } from "#lib/value-labels.ts";

const SUPPORT_TERM_SET = new Set<string>(SUPPORT_TERMS.map(term => term.toLowerCase()));
const SUPPORT_TERM_BY_LOWER = new Map(SUPPORT_TERMS.map(term => [term.toLowerCase(), term]));
const AIR_IDS = new Set(["air", "cave_air", "void_air"]);

/** The support face a term asks about; `canBePlaced*` flips which side holds the placed block. */
type SupportDirection = "supportsAbove" | "supportsBelow" | "supportsSide" | "canAttachTo";
const SUPPORT_DIRECTIONS: Record<SupportTerm, SupportDirection> = {
  supportsAbove: "supportsAbove",
  supportsBelow: "supportsBelow",
  supportsSide: "supportsSide",
  canBePlacedAbove: "supportsAbove",
  canBePlacedBelow: "supportsBelow",
  canBePlacedSide: "supportsSide",
  canAttachTo: "canAttachTo",
};

export function isPlacedTerm(term: SupportTerm): boolean {
  return term === "canAttachTo" || term.startsWith("canBePlaced");
}

/** The neighbour face an `attached` term actually uses, when the block can only attach one way. */
type AttachmentFace = "below" | "above" | "side";
const ALL_ATTACHMENT_FACES: readonly AttachmentFace[] = ["below", "above", "side"];
const SIDE_ATTACHMENT: ReadonlySet<AttachmentFace> = new Set(["side"]);
const WALL_ATTACHMENT_TAGS = new Set(["wall_signs", "wall_hanging_signs", "wall_corals"]);
const WALL_ATTACHMENT_IDS = /wall_(?:hanging_sign|sign|banner|torch|fan)$/;
const SIDE_ATTACHMENT_IDS = /(?:^|:)(?:ladder|vine|tripwire_hook|cocoa|shelf_mushroom)$/;

export function isSupportTerm(value: string): value is SupportTerm {
  return SUPPORT_TERM_SET.has(value.toLowerCase());
}

export function canonicalSupportTerm(value: string): SupportTerm | null {
  return SUPPORT_TERM_BY_LOWER.get(value.toLowerCase()) ?? null;
}

export function normalizeId(value: string): string {
  return value.trim().toLowerCase();
}

/** Compares id-like values with the same spacing as their display labels. */
export function normalizeValueText(value: string): string {
  return value.trim().toLowerCase().replaceAll("_", " ").replace(/\s+/g, " ");
}

/** Normalized text a query can use for a value: the raw value and its display label when they differ. */
export function valueMatchTexts(fieldKey: string, value: string): string[] {
  const raw = normalizeValueText(value);
  const label = propertyValueLabel(fieldKey, value);
  if (!label) return [raw];
  const pretty = normalizeValueText(label);
  return pretty === raw ? [raw] : [raw, pretty];
}

export type BlockLookup = (id: string) => RowLike | undefined;

/**
 * Whether `row` can hold the target block in the direction named by `term`.
 * The target's placement conditions are an AND of clauses, each an OR of terms.
 */
export function supportsBlock(row: RowLike, term: SupportTerm, targetId: string, lookupBlock: BlockLookup): boolean {
  if (isPlacedTerm(term)) return false;
  const target = lookupBlock(targetId);
  if (!target) return false;
  return supportsRow(row, SUPPORT_DIRECTIONS[term], target, targetId);
}

/**
 * Whether `row` can be placed on the face named by `term` of the supporter.
 * The row's own placement conditions decide this, so the supporter is the lookup.
 */
export function canBePlaced(row: RowLike, term: SupportTerm, supporterId: string, lookupBlock: BlockLookup): boolean {
  const supporter = lookupBlock(supporterId);
  if (!supporter) return false;
  return supportsRow(supporter, SUPPORT_DIRECTIONS[term], row);
}

const SUPPORT_FIELD_BLACKLIST = new Set(["id", "blockTags"]);

/**
 * Columns that describe a support term's conditions, best effort: only predicates that map to a
 * block property are returned. Placed terms are decided by the row's own conditions, so they use
 * the conditions column instead.
 */
export function supportFieldKeys(
  node: QueryNode | null,
  lookupBlock: BlockLookup | undefined,
  hasField: (key: string) => boolean,
): string[] {
  const keys: string[] = [];
  const add = (key: string | null): void => {
    if (!key || SUPPORT_FIELD_BLACKLIST.has(key) || !hasField(key) || keys.includes(key)) return;
    keys.push(key);
  };

  walkQuery(node, item => {
    if (item.type !== "support") return;
    if (isPlacedTerm(item.term)) {
      add("placementConditions");
      return;
    }
    const target = lookupBlock?.(item.block);
    if (!target) return;
    const direction = SUPPORT_DIRECTIONS[item.term];
    for (const variant of placementVariantEntries(target.placementConditions)) {
      const attached = attachedFaces(variant.keys, target);
      for (const clause of variant.clauses) {
        for (const literal of clause) {
          if (literal.relation && relationRelevant(direction, literal.relation, attached)) {
            add(predicateFieldKey(literal.predicate, direction));
          }
        }
      }
    }
  });
  return keys;
}

/** The block column a predicate is checked against, or null for tags, ids and position checks. */
function predicateFieldKey(predicate: string, direction: SupportDirection): string | null {
  if (predicate === "solid") return "legacySolid";
  if (predicate === "liquid" || predicate === "empty") return "liquid";
  const face = direction === "supportsAbove" ? "top" : direction === "supportsBelow" ? "bottom" : "side";
  if (predicate === "full") return `${face}FaceFull`;
  if (predicate === "center") return face === "side" ? null : `${face}FaceCenter`;
  if (predicate === "rim") return face === "top" ? "topFaceRim" : null;
  if (predicate.startsWith("tag=") || predicate.startsWith("fluidTag=") || predicate.startsWith("block=")) return null;
  if (/^(?:air|water|lava|self|sky|complex)$/.test(predicate) || predicate.startsWith("light")) return null;
  // Comparison predicates (`igniteOdds>0`) name the field on the left; direct names pass through.
  const comparison = /^([A-Za-z]+)\s*[<>=]/.exec(predicate);
  return comparison ? comparison[1]! : predicate;
}

function supportsRow(supporter: RowLike, direction: SupportDirection, target: RowLike, fallbackId?: string): boolean {
  const targetIds = targetIdSet(target, fallbackId);
  return placementVariantEntries(target.placementConditions).some(variant =>
    clauseSetHolds(variant.clauses, supporter, direction, targetIds, attachedFaces(variant.keys, target)),
  );
}

/** Which faces an `attached` term can reach; null means any face. */
function attachedFaces(keys: readonly string[], target: RowLike): ReadonlySet<AttachmentFace> | null {
  const faces = new Set<AttachmentFace>();
  let constrained = false;
  for (const key of keys) {
    const lower = key.toLowerCase();
    const state = /^(?:attachment|face|facing)=(.+)$/.exec(lower);
    if (state) {
      const value = state[1]!;
      if (value === "floor" || value === "up") {
        faces.add("below");
      } else if (value === "ceiling" || value === "down") {
        faces.add("above");
      } else if (
        value.includes("wall") ||
        value.includes("side") ||
        ["north", "east", "south", "west"].includes(value)
      ) {
        faces.add("side");
      } else {
        continue;
      }
      constrained = true;
    } else if (/\bwall\b/.test(lower)) {
      // A family variant named after its wall-mounted member, such as "Oak Wall Sign".
      faces.add("side");
      constrained = true;
    }
  }
  return constrained ? faces : rowAttachedFaces(target);
}

function rowAttachedFaces(target: RowLike): ReadonlySet<AttachmentFace> | null {
  const tags = Array.isArray(target.blockTags) ? target.blockTags : [];
  if (tags.some(tag => typeof tag === "string" && WALL_ATTACHMENT_TAGS.has(tag.toLowerCase()))) {
    return SIDE_ATTACHMENT;
  }
  const ids = [...targetIdSet(target)];
  if (ids.length > 0 && ids.every(id => WALL_ATTACHMENT_IDS.test(id) || SIDE_ATTACHMENT_IDS.test(id))) {
    return SIDE_ATTACHMENT;
  }
  return null;
}

function targetIdSet(target: RowLike, fallbackId?: string): ReadonlySet<string> {
  const values = Array.isArray(target.id) ? target.id : [target.id];
  const ids = values.filter((id): id is string => typeof id === "string").map(id => id.toLowerCase());
  if (ids.length === 0 && fallbackId) ids.push(fallbackId.toLowerCase());
  return new Set(ids);
}

/**
 * `[]` means no restriction, so it supports anything. Otherwise a candidate has to
 * satisfy at least one whole clause and cannot disprove any other.
 */
function clauseSetHolds(
  clauses: readonly { relation?: PlacementRelation; predicate: string; negated?: boolean }[][],
  row: RowLike,
  direction: SupportDirection,
  targetIds: ReadonlySet<string>,
  attached: ReadonlySet<AttachmentFace> | null,
): boolean {
  if (clauses.length === 0) return true;
  let anyHeld = false;
  for (const clause of clauses) {
    const result = clauseHolds(clause, row, direction, targetIds, attached);
    if (result === false) return false;
    if (result === true) anyHeld = true;
  }
  return anyHeld;
}

function clauseHolds(
  clause: readonly { relation?: PlacementRelation; predicate: string; negated?: boolean }[],
  row: RowLike,
  direction: SupportDirection,
  targetIds: ReadonlySet<string>,
  attached: ReadonlySet<AttachmentFace> | null,
): boolean | null {
  let unknown = false;
  for (const literal of clause) {
    // Own-position checks such as light, and checks on other neighbours, cannot
    // be verified from the supporting block; they leave the clause open.
    if (!literal.relation || !relationRelevant(direction, literal.relation, attached)) {
      unknown = true;
      continue;
    }
    const holds =
      direction === "canAttachTo" && literal.relation === "attached"
        ? attachedPredicateHolds(literal.predicate, attached, row, targetIds)
        : predicateHolds(literal.predicate, direction, row, targetIds);
    if (holds === null) {
      unknown = true;
      continue;
    }
    if (literal.negated ? !holds : holds) return true;
  }
  return unknown ? null : false;
}

function relationRelevant(
  direction: SupportDirection,
  relation: PlacementRelation,
  attached: ReadonlySet<AttachmentFace> | null,
): boolean {
  if (direction === "canAttachTo") return relation === "attached";
  if (relation === "adjacent") return true;
  if (relation === "attached") {
    // A block attached to the face below it is supported by the block we test above.
    const face: AttachmentFace =
      direction === "supportsAbove" ? "below" : direction === "supportsBelow" ? "above" : "side";
    return !attached || attached.has(face);
  }
  if (direction === "supportsAbove") return relation === "below";
  if (direction === "supportsBelow") return relation === "above";
  return relation === "sides" || ["north", "south", "east", "west"].includes(relation);
}

/** `canAttachTo` succeeds when any face the block can attach to satisfies the predicate. */
function attachedPredicateHolds(
  predicate: string,
  attached: ReadonlySet<AttachmentFace> | null,
  row: RowLike,
  targetIds: ReadonlySet<string>,
): boolean | null {
  const faces = attached && attached.size > 0 ? attached : ALL_ATTACHMENT_FACES;
  let unknown = false;
  for (const face of faces) {
    const holds = predicateHolds(predicate, directionForFace(face), row, targetIds);
    if (holds === true) return true;
    if (holds === null) unknown = true;
  }
  return unknown ? null : false;
}

function directionForFace(face: AttachmentFace): SupportDirection {
  if (face === "below") return "supportsAbove";
  if (face === "above") return "supportsBelow";
  return "supportsSide";
}

/** Whether a neighbour predicate holds for `row`; null when it cannot be checked from a row. */
function predicateHolds(
  predicate: string,
  direction: SupportDirection,
  row: RowLike,
  targetIds: ReadonlySet<string>,
): boolean | null {
  switch (predicate) {
    case "solid":
      return anyTrue(row.legacySolid);
    case "liquid":
      return anyTrue(row.liquid);
    case "air":
      return idMatches(row, id => AIR_IDS.has(id));
    case "empty":
      return !anyTrue(row.liquid);
    case "water":
      return idMatches(row, id => id === "water");
    case "lava":
      return idMatches(row, id => id === "lava");
    case "self":
      return idMatches(row, id => targetIds.has(id));
    case "full":
      return faceProperty(row, direction, "Full");
    case "center":
      return faceProperty(row, direction, "Center");
    case "rim":
      return faceProperty(row, direction, "Rim");
    case "complex":
      return null;
    case "sky":
      return null;
    case "topFaceFull":
    case "topFaceCenter":
    case "topFaceRim":
    case "bottomFaceFull":
    case "bottomFaceCenter":
    case "sideFaceFull":
    case "topFaceCollision":
    case "bottomFaceCollision":
    case "sideFaceCollision":
      return anyTrue(row[predicate]);
  }

  if (predicate.startsWith("tag=")) return tagsInclude(row, predicate.slice("tag=".length));
  if (predicate.startsWith("block=")) {
    const id = normalizeId(predicate.slice("block=".length));
    return idMatches(row, candidate => candidate === id);
  }
  // The candidate's fluid is not part of a block row, and light is a position check.
  if (predicate.startsWith("fluidTag=") || predicate.startsWith("light")) return null;

  const comparison = /^(igniteOdds|burnOdds)(>=|<=|>|<|=)(-?\d+(?:\.\d+)?)$/.exec(predicate);
  if (comparison) {
    const [, field, operator, raw] = comparison;
    const target = Number(raw);
    const test = (value: number): boolean => {
      switch (operator) {
        case ">=":
          return value >= target;
        case "<=":
          return value <= target;
        case ">":
          return value > target;
        case "<":
          return value < target;
        default:
          return value === target;
      }
    };
    return anyNumber(row[field!], test);
  }

  if (/[<>=]/.test(predicate)) return null;
  return typeof row[predicate] === "undefined" ? null : anyTrue(row[predicate]);
}

function faceProperty(row: RowLike, direction: SupportDirection, kind: "Full" | "Center" | "Rim"): boolean {
  const face = direction === "supportsAbove" ? "top" : direction === "supportsBelow" ? "bottom" : "side";
  if (face === "side" && kind !== "Full") return false;
  if (face === "bottom" && kind === "Rim") return false;
  return anyTrue(row[`${face}Face${kind}`]);
}

function idMatches(row: RowLike, test: (id: string) => boolean): boolean {
  if (Array.isArray(row.id)) return row.id.some(id => typeof id === "string" && test(id.toLowerCase()));
  return typeof row.id === "string" && test(row.id.toLowerCase());
}

function tagsInclude(row: RowLike, tag: string): boolean {
  const values = row.blockTags;
  if (!Array.isArray(values)) return false;
  const needle = normalizeId(tag);
  return values.some(value => typeof value === "string" && value.toLowerCase() === needle);
}

function anyTrue(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(anyTrue);
  if (value !== null && typeof value === "object") return Object.values(value).some(anyTrue);
  return value === true;
}

function anyNumber(value: unknown, test: (value: number) => boolean): boolean {
  if (Array.isArray(value)) return value.some(item => anyNumber(item, test));
  if (value !== null && typeof value === "object") {
    return Object.values(value).some(item => anyNumber(item, test));
  }
  return typeof value === "number" && test(value);
}
