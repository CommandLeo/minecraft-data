import { BlockEmoji } from "#components/BlockEmoji.tsx";
import { useNameLookup } from "#components/NameMapsContext.tsx";
import type { FamilyMember } from "#lib/data-types.ts";
import { localizedName } from "#lib/names.ts";

export function MemberList({ members, emojis }: { members: readonly FamilyMember[]; emojis: Record<string, string> }) {
  const { dataset, names } = useNameLookup();
  return (
    <ul className="family-card-list">
      {members.map(member => (
        <li key={member.id}>
          <BlockEmoji src={emojis[member.id]} />
          {localizedName(dataset, member.id, names, member.name)}
        </li>
      ))}
    </ul>
  );
}
