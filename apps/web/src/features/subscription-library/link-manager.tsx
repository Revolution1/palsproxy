import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Plus } from "lucide-react";
import {
  okSchema,
  subscriptionLinksSchema,
  type SubscriptionLinkMetadata,
} from "@palsproxy/contracts";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { ConfirmAction } from "../../components/confirm-action";
import { formatDate } from "../../i18n";
import { useCircleCommand, useCircleQuery } from "../circle/hooks";
import { Feedback, QueryView } from "../circle/common";
import { SubscriptionLinkControls } from "./link-controls";
import { LinkLabelDialog } from "./link-label-dialog";

export function SubscriptionLinkManager({ id }: { id: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-t pt-4">
      <CollapsibleTrigger asChild>
        <Button variant="ghost" className="w-full justify-between">
          {t("subscriptionLinks.manage")}
          <ChevronDown size={16} className={open ? "rotate-180" : ""} />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>{open && <LinkList id={id} />}</CollapsibleContent>
    </Collapsible>
  );
}

function LinkList({ id }: { id: string }) {
  const { t } = useTranslation();
  const query = useCircleQuery(
    `/subscriptions/${id}/links`,
    subscriptionLinksSchema,
  );
  const [editing, setEditing] = useState<string | null>(null);
  const data = query.data;
  return (
    <div className="grid gap-4 pt-4">
      <p className="text-sm text-muted-foreground">
        {t("subscriptionLinks.hint")}
      </p>
      <QueryView query={query}>
        {data && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground">
                {t("subscriptionLinks.count", {
                  count: data.items.length,
                  limit: data.limit,
                })}
              </span>
              <Button
                variant="outline"
                disabled={data.items.length >= data.limit}
                onClick={() => setEditing("new")}
              >
                <Plus size={15} />
                {t("subscriptionLinks.add")}
              </Button>
            </div>
            {data.items.length >= data.limit && (
              <p role="status" className="text-sm text-muted-foreground">
                {t("subscriptionLinks.limitReached")}
              </p>
            )}
            <ul className="grid gap-4">
              {data.items.map((link) => (
                <LinkItem
                  key={link.id}
                  id={id}
                  link={link}
                  revision={data.revision}
                  parentPaused={data.subscription_status === "paused"}
                  rename={() => setEditing(link.id)}
                />
              ))}
            </ul>
            {editing && (
              <LinkLabelDialog
                id={id}
                revision={data.revision}
                limitReached={data.items.length >= data.limit}
                link={data.items.find((link) => link.id === editing)}
                close={() => setEditing(null)}
              />
            )}
          </>
        )}
      </QueryView>
    </div>
  );
}

function LinkItem({
  id,
  link,
  revision,
  parentPaused,
  rename,
}: {
  id: string;
  link: SubscriptionLinkMetadata;
  revision: number;
  parentPaused: boolean;
  rename: () => void;
}) {
  const { t } = useTranslation();
  const command = useCircleCommand(okSchema);
  const path = `/subscriptions/${id}/links/${link.id}`;
  const name = link.label || t("subscriptionOverview.defaultLink");
  const statusLabel = t(
    link.status === "active"
      ? "subscriptionLinks.pause"
      : "subscriptionLinks.resume",
  );
  return (
    <li aria-label={name} className="grid min-w-0 gap-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="min-w-0 break-words [overflow-wrap:anywhere]">{name}</h3>
        <div className="flex flex-wrap gap-2">
          {link.is_default && (
            <Badge variant="outline">
              {t("subscriptionOverview.defaultLink")}
            </Badge>
          )}
          <Badge variant="secondary">{t("subscriptions." + link.status)}</Badge>
        </div>
      </div>
      <dl className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
        <div>
          <dt>{t("subscriptionLinks.created")}</dt>
          <dd>{formatDate(Date.parse(link.created_at) / 1000)}</dd>
        </div>
        <div>
          <dt>{t("subscriptionLinks.lastDownload")}</dt>
          <dd>
            {link.last_download_at
              ? formatDate(Date.parse(link.last_download_at) / 1000)
              : t("subscriptionLinks.never")}
          </dd>
        </div>
      </dl>
      {parentPaused && (
        <p className="text-sm">{t("subscriptions.pausedHint")}</p>
      )}
      <SubscriptionLinkControls
        key={`${link.id}:${revision}`}
        id={id}
        linkId={link.id}
        revision={revision}
        expanded
        disabled={parentPaused || link.status === "paused" || command.isPending}
      />
      <div className="flex flex-wrap gap-2 border-t pt-3">
        <Button variant="ghost" disabled={command.isPending} onClick={rename}>
          {t("subscriptionLinks.rename")}
        </Button>
        <ConfirmAction
          title={statusLabel}
          description={t("subscriptionLinks.statusHint")}
          disabled={command.isPending}
          error={<Feedback error={command.error} />}
          trigger={
            <Button variant="outline" disabled={command.isPending}>
              {statusLabel}
            </Button>
          }
          onConfirm={() =>
            command.mutateAsync({
              path: path + "/status",
              method: "PUT",
              revision,
              input: { status: link.status === "active" ? "paused" : "active" },
            })
          }
        />
        <ConfirmAction
          title={t("subscriptions.reset")}
          description={t("subscriptionLinks.resetHint")}
          disabled={command.isPending}
          error={<Feedback error={command.error} />}
          trigger={
            <Button variant="outline" disabled={command.isPending}>
              {t("subscriptions.reset")}
            </Button>
          }
          onConfirm={() =>
            command.mutateAsync({ path: path + "/reset", revision })
          }
        />
      </div>
    </li>
  );
}
