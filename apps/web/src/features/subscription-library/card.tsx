import { ProcessingSummary } from "./processing-summary";
import { BaseNodeCount } from "./base-node-count";
import { SubscriptionActions } from "./actions";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { subscriptionSummarySchema, z } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { formatDate } from "../../i18n";
import { CopySubscriptionLink } from "./copy-link";
import {
  ArrowUpRight,
  Blocks,
  Braces,
  CircleCheck,
  Clock3,
  Layers,
  Network,
  Pause,
} from "lucide-react";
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
          <Link
            className="transition-colors hover:text-info"
            to={"/subscriptions/" + item.id}
          >
            {item.name}
          </Link>
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant={item.status === "active" ? "success" : "warning"}>
            {item.status === "active" ? (
              <CircleCheck aria-hidden="true" />
            ) : (
              <Pause aria-hidden="true" />
            )}
            {t("subscriptions." + item.status)}
          </Badge>
          <SubscriptionActions item={item} />
        </div>
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="inline-flex items-center gap-1.5">
          <Layers aria-hidden="true" className="size-3.5 text-info" />
          {t("sourceLibrary.selected", { count: item.source_count ?? 0 })}
        </span>
        <Badge variant={item.script || item.template ? "purpose" : "outline"}>
          {item.script ? (
            <Braces aria-hidden="true" />
          ) : (
            <Blocks aria-hidden="true" />
          )}
          <ProcessingSummary value={item} />
        </Badge>
      </p>
      <div className="subscription-summary">
        <div className="flex items-center gap-3">
          <span
            className="inline-grid size-10 shrink-0 place-items-center rounded-lg bg-info-soft"
            aria-hidden="true"
          >
            <Network className="size-5 text-info" />
          </span>
          <BaseNodeCount
            count={item.base_node_count}
            generatedAt={item.base_generated_at}
          />
        </div>
      </div>
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Clock3 aria-hidden="true" className="size-3.5" />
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
          initialTarget={item.target}
          disabled={
            item.status === "paused" ||
            item.default_link_requires_reset ||
            item.default_link_status === "paused"
          }
        />
        <Button asChild variant="outline">
          <Link to={"/subscriptions/" + item.id}>
            {t("shell.viewSubscription")}
            <ArrowUpRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </article>
  );
}
