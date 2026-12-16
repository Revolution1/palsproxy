import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";

export function MemberAvatar({
  member,
  className,
}: {
  member: { display_name: string; avatar_url?: string | null };
  className?: string;
}) {
  return (
    <Avatar className={className}>
      {member.avatar_url && (
        <AvatarImage
          src={member.avatar_url}
          referrerPolicy="no-referrer"
          alt=""
          className="object-cover"
        />
      )}
      <AvatarFallback>{Array.from(member.display_name)[0]}</AvatarFallback>
    </Avatar>
  );
}
