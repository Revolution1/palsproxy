import { Radio } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { adminOverviewSchema, z } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { formatNumber } from "../../i18n";

type Summary = NonNullable<
  z.infer<typeof adminOverviewSchema>["source_attention"]
>;
export function AdminSourceAttention({ summary }: { summary: Summary }) {
  const { t } = useTranslation();
  return (
    <section
      className="panel space-y-4"
      aria-label={t("adminSourceAttention.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2">
          <Radio className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          {t("adminSourceAttention.title")}
        </h2>
        <Button variant="outline" asChild>
          <Link to="/admin/resources?attention=any">
            <span className={summary.count > 0 ? "font-semibold text-warning" : undefined}>
              {t("adminSourceAttention.viewAll", { count: formatNumber(summary.count) })}
            </span>
          </Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("adminSourceAttention.hint")}
      </p>
      {summary.items.length ? (
        <ul className="m-0! list-none divide-y p-0!">
          {summary.items.map((source) => (
            <li
              key={source.id}
              className="flex flex-wrap items-center justify-between gap-3 py-4"
            >
              <div className="min-w-0">
                <strong className="break-words">{source.name}</strong>
                <p className="text-sm text-muted-foreground">
                  {source.owner_name} ·{" "}
                  {t("adminSourceAttention.reasons." + source.reason)}
                </p>
              </div>
              <Button variant="outline" asChild>
                <Link to={"/admin/resources?source_id=" + source.id}>
                  {t("adminSourceAttention.inspect")}
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("adminSourceAttention.empty")}</p>
      )}
    </section>
  );
}
