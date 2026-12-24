import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ExternalLink, CheckCircle2 } from "lucide-react";
import {
  newer,
  releasePolicySchema,
  siteUpgradeSchema,
  type SiteUpgrade,
  type AvailableUpdate,
} from "@palsproxy/contracts";
import { SelectField } from "../../components/fields";
import { Label } from "../../components/ui/label";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Skeleton } from "../../components/ui/skeleton";
import { Feedback } from "./common";
import { useCircleCommand } from "./hooks";

export function ReleaseSettings({
  site,
  discovery,
  busy,
}: {
  site: NonNullable<SiteUpgrade["upstream"]>;
  discovery?: AvailableUpdate;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const { policy, version, agent } = site;
  const client = useQueryClient();
  const command = useCircleCommand(releasePolicySchema);
  const launch = useCircleCommand(siteUpgradeSchema, { timeoutMs: 35000 });
  const [channel, selectChannel] = useState<string>(policy.channel);
  const [mode, selectMode] = useState<string>(policy.mode);
  const changed = channel !== policy.channel || mode !== policy.mode;
  const approved =
    policy.approved && newer(policy.approved, version) ? policy.approved : null;
  const savedApproval =
    mode === "manual" && (channel === "preview" || !approved?.includes("-"))
      ? approved
      : null;
  const checked =
    discovery?.source === "upstream" &&
    discovery.current === version &&
    discovery.channel === policy.channel;
  const { build } = site;
  const running = build?.state === "running";
  const target = running ? build.version : checked ? discovery.version : null;
  const deployment = checked ? discovery.deployment : undefined;
  const locked =
    command.isPending ||
    command.isSuccess ||
    launch.isPending ||
    launch.isSuccess;
  function start() {
    if (!deployment || !target || !policy.revision || changed || locked || busy)
      return;
    launch.mutate(
      {
        path: "/admin/site-upgrade/upstream",
        input: { version: target, deployment, revision: policy.revision },
      },
      {
        onSettled: (_, error) => {
          if (error)
            void client.invalidateQueries({
              queryKey: ["circle"],
              predicate: (q) => q.queryKey[2] === "/admin/site-upgrade",
            });
          void client.invalidateQueries({ queryKey: ["available-update"] });
        },
      },
    );
  }
  function save(allowed: string | null) {
    const input = releasePolicySchema.parse({
      channel,
      mode,
      approved: allowed,
      revision: policy.revision,
    });
    command.mutate(
      { method: "PUT", path: "/admin/site-upgrade/channel", input },
      {
        onSuccess: () => {
          void client.invalidateQueries({ queryKey: ["available-update"] });
        },
      },
    );
  }
  return (
    <div className="space-y-5 leading-relaxed">
      <section className="overflow-hidden rounded-xl border bg-card">
        <div
          className={
            target
              ? "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 p-4 min-[380px]:gap-3 sm:gap-8 sm:p-6"
              : "p-5 sm:p-6"
          }
        >
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm! font-medium! text-muted-foreground">
              {t("siteUpgrade.serving")}
            </h2>
            <p className="break-all font-mono text-base font-semibold sm:text-xl">
              v{version}
            </p>
            <p className="text-xs text-muted-foreground">Agent v{agent}</p>
          </div>
          {target && (
            <>
              <ArrowRight
                className="size-4 text-muted-foreground sm:size-5"
                aria-hidden
              />
              <div className="min-w-0 space-y-1">
                <h2 className="flex flex-wrap items-center gap-1.5 text-sm! font-medium!">
                  {t("updates.available")}
                  <Badge variant="info">
                    {t(
                      target.includes("-")
                        ? "release.preview"
                        : "channel.stableLabel",
                    )}
                  </Badge>
                </h2>
                <p className="break-all font-mono text-base font-semibold sm:text-xl">
                  v{target}
                </p>
                <a
                  className="inline-flex items-center gap-1 text-xs underline underline-offset-4"
                  target="_blank"
                  rel="noreferrer"
                  href={
                    "https://github.com/Revolution1/palsproxy/releases/tag/v" +
                    target
                  }
                >
                  {t("updates.notes")}
                  <ExternalLink className="size-3" aria-hidden />
                </a>
              </div>
            </>
          )}
        </div>
        <div
          role="status"
          className="space-y-3 border-t bg-muted/40 px-5 py-4 sm:px-6"
        >
          {build && (running || build.state !== "succeeded" || !target) && (
            <div className="space-y-2">
              <p className="font-medium">
                {t("updates.build." + build.state, { version: build.version })}
              </p>
              {running && (
                <p className="text-muted-foreground">
                  {t("updates.background")}
                </p>
              )}
              {build.state === "expired" && (
                <a
                  className="inline-flex underline underline-offset-4"
                  href="https://dash.cloudflare.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("siteUpgrade.console")}
                </a>
              )}
            </div>
          )}
          {(approved || running) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {approved && (
                <p className="flex items-center gap-2 font-medium">
                  <CheckCircle2 aria-hidden className="size-4" />
                  {t("updates.approved", { version: approved })}
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={changed || locked || busy}
                onClick={() => save(null)}
              >
                {t("updates.cancel")}
              </Button>
            </div>
          )}
          {!running &&
            (!checked ? (
              busy ? (
                <Skeleton className="h-5 w-48" />
              ) : (
                <p className="text-muted-foreground">{t("updates.failed")}</p>
              )
            ) : !target ? (
              !build && (
                <p className="text-muted-foreground">
                  {t(
                    version.includes("-") && policy.channel === "stable"
                      ? "channel.wait"
                      : "updates.current",
                  )}
                </p>
              )
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="min-w-0 flex-1 text-muted-foreground">
                  {t(
                    changed
                      ? "updates.saveFirst"
                      : policy.mode === "automatic"
                        ? "updates.auto"
                        : deployment
                          ? "updates.immediateHelp"
                          : deployment === null
                            ? "updates.notReady"
                            : approved === target
                              ? "updates.waitBuild"
                              : "updates.permitHelp",
                  )}
                </p>
                {policy.mode === "manual" &&
                  !changed &&
                  (deployment || target !== approved) && (
                    <Button
                      type="button"
                      disabled={locked || busy}
                      className="max-w-full whitespace-normal break-all"
                      onClick={() => (deployment ? start() : save(target))}
                    >
                      {t(
                        launch.isPending
                          ? "siteUpgrade.starting"
                          : deployment
                            ? "updates.now"
                            : approved
                              ? "updates.replace"
                              : "updates.allow",
                        { version: target },
                      )}
                    </Button>
                  )}
              </div>
            ))}
          <Feedback error={launch.error} />
        </div>
      </section>
      <section className="space-y-4 rounded-xl border bg-card p-5 sm:p-6">
        <h2 className="font-semibold">{t("updates.settings")}</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="grid content-start gap-2">
            <Label htmlFor="release-channel">{t("channel.title")}</Label>
            <SelectField
              id="release-channel"
              value={channel}
              disabled={locked || running}
              onChange={(e) => selectChannel(e.target.value)}
            >
              <option value="stable">{t("channel.stable")}</option>
              <option value="preview">{t("channel.preview")}</option>
            </SelectField>
            <p className="text-xs leading-5 text-muted-foreground">
              {t(
                channel === "preview"
                  ? "channel.previewHelp"
                  : "channel.stableHelp",
              )}
            </p>
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="release-mode">{t("channel.mode")}</Label>
            <SelectField
              id="release-mode"
              value={mode}
              disabled={locked || running}
              onChange={(e) => selectMode(e.target.value)}
            >
              <option value="automatic">{t("channel.auto")}</option>
              <option value="manual">{t("channel.manual")}</option>
            </SelectField>
            <p className="text-xs leading-5 text-muted-foreground">
              {t(mode === "manual" ? "channel.manualHelp" : "channel.autoHelp")}
            </p>
          </div>
        </div>
        {approved && !savedApproval && (
          <p className="text-warning">
            {t("updates.clears", { version: approved })}
          </p>
        )}
        {changed && (
          <div className="flex justify-end">
            <Button
              disabled={locked || busy}
              onClick={() => save(savedApproval)}
            >
              {t("patch.save")}
            </Button>
          </div>
        )}
      </section>
      <Feedback error={command.error} />
    </div>
  );
}
