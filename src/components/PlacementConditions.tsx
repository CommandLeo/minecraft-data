import { HoverCard } from "@ark-ui/react/hover-card";
import { Portal } from "@ark-ui/react/portal";
import { Fragment } from "react";

import { MemberList } from "#components/MemberList.tsx";
import { useEmojis, useTagBlocks } from "#components/TagBlocksContext.tsx";
import { useI18n } from "#i18n/index.tsx";
import { parseClauses, RELATION_GLYPHS } from "#lib/placement.ts";

/** Renders an AND of clauses, each an OR of neighbour terms. */
export function PlacementConditions({ value }: { value: unknown }) {
  const { t } = useI18n();
  const clauses = parseClauses(value);
  if (clauses.length === 0) return <span className="cell-missing">—</span>;

  return (
    <div className="placement-conditions">
      {clauses.map((clause, clauseIndex) => (
        <Fragment key={clauseIndex}>
          {clauseIndex > 0 && <div className="placement-and">{t("placement.and")}</div>}
          <div className="placement-clause">
            {clause.terms.map((term, termIndex) => (
              <span className="placement-term" key={termIndex}>
                {termIndex > 0 && <span className="placement-or">{t("placement.or")}</span>}
                {term.relation && (
                  <span className="placement-relation">
                    {RELATION_GLYPHS[term.relation] && (
                      <span className="placement-glyph" aria-hidden="true">
                        {RELATION_GLYPHS[term.relation]}
                      </span>
                    )}
                    {term.relation}
                  </span>
                )}
                {term.negated && <span className="placement-not">{t("placement.not")}</span>}
                {term.code ? (
                  <span className="placement-predicate">
                    {term.prefix && <span className="placement-prefix">{term.prefix}</span>}
                    <TagCode code={term.code} tagId={term.tagId} />
                  </span>
                ) : (
                  <span className="placement-predicate">{term.label}</span>
                )}
              </span>
            ))}
          </div>
        </Fragment>
      ))}
    </div>
  );
}

/** A block tag that lists its blocks on hover. */
function TagCode({ code, tagId }: { code: string; tagId?: string }) {
  const { t } = useI18n();
  const tagBlocks = useTagBlocks();
  const emojis = useEmojis();
  const members = tagId ? tagBlocks?.get(tagId) : undefined;
  if (!members || members.length === 0) return <span className="placement-code">{code}</span>;

  return (
    <HoverCard.Root
      lazyMount
      unmountOnExit
      openDelay={150}
      closeDelay={100}
      positioning={{ placement: "bottom-start", strategy: "fixed" }}
    >
      <HoverCard.Trigger asChild>
        <span
          className="placement-code is-hoverable"
          tabIndex={0}
          aria-label={t("tag.aria", { tag: code, count: members.length })}
        >
          {code}
        </span>
      </HoverCard.Trigger>
      <Portal>
        <HoverCard.Positioner className="popover-positioner">
          <HoverCard.Content className="hover-card family-card tag-card">
            <div className="family-card-head">{t("tag.heading", { tag: code, count: members.length })}</div>
            <MemberList members={members} emojis={emojis} />
          </HoverCard.Content>
        </HoverCard.Positioner>
      </Portal>
    </HoverCard.Root>
  );
}
