import { useState } from "react";
import { Archive, MoreHorizontal, Pause, Play, Settings2, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  sourceImpactSchema,
  okSchema,
  type Source,
  type SourceLifecycleAction,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
import { Button } from "../../components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertCancelButton,
} from "../../components/ui/alert-dialog";
import { HelpTip } from "../../components/help-tip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";

export function SourceLifecycleActions({
  source,
  onDeleted,
}: {
  source: Source;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const [action, setAction] = useState<SourceLifecycleAction | null>(null);
  const actions: SourceLifecycleAction[] = [
    ...(source.kind === "subscription_url"
      ? ([
          source.refresh_paused ? "resume_refresh" : "pause_refresh",
        ] as SourceLifecycleAction[])
      : []),
    source.distribution_paused ? "resume_distribution" : "pause_distribution",
    source.status === "active" ? "archive" : "restore",
    ...(source.kind !== "managed"
      ? (["delete"] as SourceLifecycleAction[])
      : []),
  ];
  const additionalActions = actions.filter(
    (action) => action === "archive" || action === "delete",
  );
  return (
    <section className="rounded-lg border p-4 grid gap-3">
      <div className="flex items-center gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><Settings2 aria-hidden="true" className="size-4 text-info" />{t("sourceLifecycle.title")}</h2>
        <HelpTip label={t("sourceLifecycle.title")}>
          {t("sourceLifecycle.hint")}
        </HelpTip>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {actions
          .filter((action) => action !== "archive" && action !== "delete")
          .map((a) => (
            <Button key={a} variant="outline" onClick={() => setAction(a)}>
              {a.startsWith("resume") || a === "restore" ? (
                <Play aria-hidden="true" className="text-success" />
              ) : (
                <Pause aria-hidden="true" className="text-warning" />
              )}
              {t("sourceLifecycle." + a)}
            </Button>
          ))}
        {!!additionalActions.length && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="ml-auto">
                <MoreHorizontal aria-hidden="true" />
                {t("sourceLifecycle.moreActions")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {additionalActions.map((action) => (
                <DropdownMenuItem
                  key={action}
                  variant={action === "delete" ? "destructive" : "default"}
                  onSelect={() => setAction(action)}
                >
                  {action === "delete" ? (
                    <Trash2 aria-hidden="true" />
                  ) : (
                    <Archive aria-hidden="true" />
                  )}
                  {t("sourceLifecycle." + action)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {action && (
        <LifecycleConfirmation
          key={action}
          source={source}
          action={action}
          close={() => setAction(null)}
          onDeleted={onDeleted}
        />
      )}
    </section>
  );
}
function LifecycleConfirmation({
  source,
  action,
  close,
  onDeleted,
}: {
  source: Source;
  action: SourceLifecycleAction;
  close: () => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation(),
    query = useCircleQuery(
      "/sources/" + source.id + "/impact",
      sourceImpactSchema,
    ),
    command = useCircleCommand(okSchema);
  const [committed, setCommitted] = useState(false),
    impact = query.data;
  return (
    <AlertDialog
      open
      onOpenChange={(open) => !open && !command.isPending && close()}
    >
      <AlertDialogContent className="max-h-[85dvh] overflow-y-auto">
        <AlertDialogTitle>{t("sourceLifecycle." + action)}</AlertDialogTitle>
        <AlertDialogDescription>
          {t("sourceLifecycle." + action + "Hint")}
        </AlertDialogDescription>
        {source.kind === "managed" && (
          <p className="text-sm">{t("sourceLifecycle.managedHint")}</p>
        )}
        <QueryView query={query}>
          {impact && action === "delete" && (
            <div className="grid gap-2 text-sm">
              <p>
                {t("sourceLifecycle.affectedMembers", {
                  count: impact.members,
                })}
              </p>
              {!!impact.affected_members.length && (
                <ul className="list-disc space-y-1 break-words pl-5">
                  {impact.affected_members.map((member) => (
                    <li key={member.id}>{member.display_name}</li>
                  ))}
                </ul>
              )}
              {impact.members > impact.affected_members.length && (
                <p className="text-muted-foreground">
                  {t("sourceLifecycle.moreAffected", {
                    count: impact.members - impact.affected_members.length,
                  })}
                </p>
              )}
            </div>
          )}
          {impact && action !== "delete" && (
            <div className="grid gap-2 text-sm">
              <p>
                {t("sourceLifecycle.impact", {
                  active: impact.active_subscriptions,
                  paused: impact.paused_subscriptions,
                  members: impact.members,
                })}
              </p>
              <p>
                {t("sourceLifecycle.jobs", { count: impact.active_sync_jobs })}
              </p>
              {!!impact.own_subscriptions.length && (
                <ul className="list-disc pl-5">
                  {impact.own_subscriptions.map((sub) => (
                    <li key={sub.id}>
                      <Link
                        className="underline"
                        to={"/subscriptions/" + sub.id}
                      >
                        {sub.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {!!impact.other_subscriptions && (
                <p className="text-muted-foreground">
                  {t("sourceLifecycle.privateDependencies", {
                    count: impact.other_subscriptions,
                  })}
                </p>
              )}
              {impact.own_subscriptions_total >
                impact.own_subscriptions.length && (
                <p className="hint">{t("sourceLifecycle.moreDependencies")}</p>
              )}
            </div>
          )}
        </QueryView>
        <Feedback error={command.error} />
        {command.error && (
          <Button
            variant="outline"
            onClick={() => {
              command.reset();
              void query.refetch();
            }}
          >
            {t("sourceLifecycle.reviewAgain")}
          </Button>
        )}
        <AlertDialogFooter>
          <AlertCancelButton disabled={command.isPending}>
            {t("interaction.cancel")}
          </AlertCancelButton>
          <Button
            variant={
              action.startsWith("resume") || action === "restore"
                ? "default"
                : "destructive"
            }
            disabled={
              !impact ||
              query.isFetching ||
              query.isError ||
              command.isPending ||
              committed ||
              !!command.error
            }
            onClick={async () => {
              if (!impact) return;
              try {
                await command.mutateAsync({
                  path: "/sources/" + source.id + "/lifecycle",
                  method: "PUT",
                  revision: impact.revision,
                  input: { action, impact_token: impact.impact_token },
                });
                setCommitted(true);
                close();
                if (action === "delete") onDeleted();
              } catch {
                /* Keep the reviewed dialog and error visible. */
              }
            }}
          >
            {t(command.isPending ? "common.working" : "sourceLifecycle." + action)}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
