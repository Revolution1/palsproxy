import { useTranslation } from "react-i18next";
import { Badge } from "../../components/ui/badge";

export function MemberGroups({
  groups,
}: {
  groups: { id: string; name: string }[];
}) {
  const { t } = useTranslation();
  if (!groups.length) return null;
  return (
    <ul aria-label={t("circle.groups")} className="flex flex-wrap gap-2">
      {groups.map((group) => (
        <li key={group.id} className="min-w-0 max-w-full">
          <Badge
            variant="secondary"
            className="max-w-full justify-start whitespace-normal text-left"
          >
            <span className="min-w-0 whitespace-normal break-all">{group.name}</span>
          </Badge>
        </li>
      ))}
    </ul>
  );
}
