import { ProcessingSummary } from "./processing-summary";
import { BaseNodeCount } from "./base-node-count";
import { SubscriptionActions } from "./actions";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { subscriptionSummarySchema, z } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { HelpTip } from "../../components/help-tip";
import { formatDate, formatNumber } from "../../i18n";
import { CopySubscriptionLink } from "./copy-link";
export function SubscriptionCard({
  item,
}: {
  item: z.infer<typeof subscriptionSummarySchema>;
}) {
  const { t } = useTranslation();
  return (
    <article className="panel subscription-card">
      <div className="row between">
        <h2 className="min-w-0 break-words">
          <Link to={"/subscriptions/" + item.id}>{item.name}</Link>
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant="secondary">{t("subscriptions." + item.status)}</Badge>
          <SubscriptionActions item={item} />
        </div>
      </div>
      <p>
        {item.target === "surge" ? "Surge" : item.target === "sing-box" ? "sing-box" : "Mihomo"} ·{" "}
        {t("sourceLibrary.selected", { count: item.source_count ?? 0 })} ·{" "}
        <ProcessingSummary value={item} />
      </p>
      <div className="subscription-summary">
        <BaseNodeCount
          count={item.base_node_count}
          generatedAt={item.base_generated_at}
        />
        <div>
          <strong>{item.link_count ?? 1}</strong>
          <span>
            {t("subscriptions.link")}
            <HelpTip label={t("subscriptions.link")}>
              {t("subscriptions.hint")}
            </HelpTip>
          </span>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground mb-3">
        <span>
          {t("sources.cost")}{" "}
          <strong className="text-foreground">
            {item.record?.monthly_cost == null
              ? "—"
              : formatNumber(item.record.monthly_cost) +
                " " +
                item.record.currency}
          </strong>
        </span>
        <span>
          {t("sources.traffic")}{" "}
          <strong className="text-foreground">
            {item.record?.monthly_traffic_gb == null
              ? "—"
              : formatNumber(item.record.monthly_traffic_gb) + " GB"}
          </strong>
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("subscriptions.updated")} ·{" "}
        <time dateTime={item.updated_at}>
          {formatDate(Date.parse(item.updated_at) / 1000)}
        </time>
      </p>
      <div className="row card-actions">
        <CopySubscriptionLink
          key={item.revision}
          id={item.id}
          revision={item.revision}
          disabled={
            item.status === "paused" || item.default_link_status === "paused"
          }
        />
        <Button asChild variant="outline">
          <Link to={"/subscriptions/" + item.id}>
            {t("shell.viewSubscription")}
          </Link>
        </Button>
      </div>
    </article>
  );
}
