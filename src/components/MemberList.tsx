import { BlockEmoji } from "#components/BlockEmoji.tsx";
import type { FamilyMember } from "#lib/data-types.ts";

export function MemberList({ members, emojis }: { members: readonly FamilyMember[]; emojis: Record<string, string> }) {
  return (
    <ul className="family-card-list">
      {members.map(member => (
        <li key={member.id}>
          <BlockEmoji src={emojis[member.id]} />
          {member.name}
        </li>
      ))}
    </ul>
  );
}
