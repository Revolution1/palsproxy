import { useTranslation } from "react-i18next";
export function MemberShareCount({ count }: { count: number | null }) {
  const { t } = useTranslation();
  return (
    <p className="m-0! text-sm text-muted-foreground">
      {count === null
        ? t("circle.shareCountUnknown")
        : t("circle.visibleShareCount", { count })}
    </p>
  );
}
