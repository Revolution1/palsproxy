import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { subscriptionSummarySchema, z } from "@palsproxy/contracts";
import { ArrowUpRight, CircleCheck, Clock3, Layers, Pause } from "lucide-react";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { formatDate } from "../../i18n";
import { ProcessingSummary } from "./processing-summary";
import { BaseNodeCount } from "./base-node-count";
import { SubscriptionActions } from "./actions";
import { SubscriptionLinkControls } from "./link-controls";

export function SubscriptionCard({
  item,
}: {
  item: z.infer<typeof subscriptionSummarySchema>;
}) {
  const { t } = useTranslation();
  const { search } = useLocation();
  const detail = {
    to: "/subscriptions/" + item.id,
    state: { listSearch: search },
  };
  return (
    <article className="subscription-row">
      <div className="grid min-w-0 gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 font-semibold [overflow-wrap:anywhere]">
            <Link className="line-clamp-2 underline-offset-4 hover:underline" title={item.name} {...detail}>
              {item.name}
            </Link>
          </h2>
          <Badge variant={item.status === "active" ? "success" : "warning"}>
            {item.status === "active" ? (
              <CircleCheck aria-hidden />
            ) : (
              <Pause aria-hidden />
            )}
            {t("subscriptions." + item.status)}
          </Badge>
          <span className="text-sm text-muted-foreground">
            <ProcessingSummary value={item} />
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Layers aria-hidden className="size-3.5" />
            {t("sourceLibrary.selected", { count: item.source_count ?? 0 })}
          </span>
          <BaseNodeCount
            compact
            count={item.base_node_count}
            generatedAt={item.base_generated_at}
          />
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <Clock3 aria-hidden className="size-3.5" />
            <span className="sr-only">{t("subscriptions.updated")}</span>
            <time title={t("subscriptions.updated")} dateTime={item.updated_at}>
              {formatDate(Date.parse(item.updated_at) / 1000)}
            </time>
          </span>
        </div>
      </div>
      <SubscriptionLinkControls
        key={item.revision}
        id={item.id}
        revision={item.revision}
        initialTarget={item.target}
        disabled={
          item.status === "paused" ||
          item.default_link_requires_reset ||
          item.default_link_status === "paused"
        }
      >
        <Button asChild variant="outline">
          <Link {...detail}>
            {t("subscriptionList.details")}
            <ArrowUpRight aria-hidden className="max-sm:hidden" />
          </Link>
        </Button>
        <SubscriptionActions item={item} />
      </SubscriptionLinkControls>
    </article>
  );
}
