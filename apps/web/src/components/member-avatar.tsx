import { Avatar } from "./ui/avatar";

export function MemberAvatar({
  member,
  className,
}: {
  member: { display_name: string; avatar_url?: string | null };
  className?: string;
}) {
  return (
    <Avatar
      name={member.display_name}
      src={member.avatar_url ?? undefined}
      className={className}
    />
  );
}
