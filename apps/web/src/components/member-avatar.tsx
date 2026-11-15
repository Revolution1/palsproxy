import { memberAvatarPath } from "@palsproxy/contracts";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";

export function MemberAvatar({
  member,
  className,
  preview,
}: {
  member: { id: string; display_name: string; avatar_hash?: string | null };
  className?: string;
  preview?: string | null;
}) {
  const src =
    preview === undefined
      ? member.avatar_hash
        ? memberAvatarPath(member.id, member.avatar_hash)
        : undefined
      : (preview ?? undefined);
  return (
    <Avatar className={className}>
      {src && <AvatarImage src={src} alt="" className="object-cover" />}
      <AvatarFallback>{Array.from(member.display_name)[0]}</AvatarFallback>
    </Avatar>
  );
}
