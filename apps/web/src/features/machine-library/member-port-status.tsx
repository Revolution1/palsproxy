import { useTranslation } from "react-i18next";
import {
  managedMemberCapacity,
  type nodeSummarySchema,
  type z,
} from "@palsproxy/contracts";
export function MemberPortStatus({
  node,
}: {
  node: z.infer<typeof nodeSummarySchema>;
}) {
  const { t, i18n } = useTranslation(),
    capacity = managedMemberCapacity(node.settings),
    number = new Intl.NumberFormat(i18n.language);
  if (capacity === null) return null;
  return (
    <section
      className="grid gap-3 rounded-lg border p-4"
      aria-label={t("chachaPorts.title")}
    >
      <h3 className="text-sm font-medium">{t("chachaPorts.title")}</h3>
      <dl className="grid grid-cols-3 gap-4 text-sm">
        {[
          ["capacity", capacity],
          ["assigned", node.member_ids.length],
          ["waiting", node.pending_member_count],
        ].map(([key, count]) => (
          <div key={key}>
            <dt className="min-h-10 text-muted-foreground sm:min-h-0">{t("chachaPorts." + key)}</dt>
            <dd className="mt-2 font-medium tabular-nums">
              {number.format(Number(count))}
            </dd>
          </div>
        ))}
      </dl>
      {node.pending_member_count > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("chachaPorts.waitingHint")}
        </p>
      )}
    </section>
  );
}
