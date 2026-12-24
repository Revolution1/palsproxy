import { useState } from "react";
import { SelectField } from "../../components/fields";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { patchPolicySchema, type PatchPolicy } from "@palsproxy/contracts";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  releasePolicySchema,
  releaseVersionSchema,
  newer,
  siteUpgradeSchema,
  type SiteUpgrade,
  type VersionPair,
} from "@palsproxy/contracts";
import { siteDateTimeFormat } from "../../i18n";
import { Button } from "../../components/ui/button";
import { Feedback, QueryView } from "./common";
import { useCircleCommand, useCircleQuery } from "./hooks";

function Versions({ pair }: { pair: VersionPair }) {
  return (
    <div className="space-y-1 font-mono text-sm">
      <div>PalsProxy v{pair.panel.version}</div>
      <div>Agent v{pair.agent.version}</div>
    </div>
  );
}
function ReleaseSettings({
  site,
}: {
  site: NonNullable<SiteUpgrade["upstream"]>;
}) {
  const { t } = useTranslation();
  const { policy, version, agent } = site;
  const command = useCircleCommand(releasePolicySchema);
  const [channel, selectChannel] = useState<string>(policy.channel);
  const [mode, selectMode] = useState<string>(policy.mode);
  const previous =
    policy.approved && newer(policy.approved, version) ? policy.approved : "";
  const [target, setTarget] = useState(previous);
  const approved =
    mode === "manual" ? target.trim().replace(/^v/, "") || null : null;
  const input = releasePolicySchema.safeParse({
    channel,
    mode,
    approved,
    revision: policy.revision,
  });
  const invalid = !input.success || (!!approved && !newer(approved, version));
  const changed =
    channel !== policy.channel ||
    mode !== policy.mode ||
    (approved ?? "") !== previous;
  return (
    <div className="space-y-4 leading-relaxed">
      <div className="rounded-xl border bg-card p-5 space-y-2">
        <h2 className="font-medium text-muted-foreground">
          {t("siteUpgrade.serving")}
        </h2>
        <div className="font-mono">
          PalsProxy v{version} · Agent v{agent}
        </div>
        {version.includes("-") && policy.channel === "stable" && (
          <p>{t("channel.wait")}</p>
        )}
      </div>
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="release-channel">{t("channel.title")}</Label>
            <SelectField
              id="release-channel"
              value={channel}
              disabled={command.isPending}
              onChange={(e) => {
                selectChannel(e.target.value);
                if (target.includes("-")) setTarget("");
              }}
            >
              <option value="stable">{t("channel.stable")}</option>
              <option value="preview">{t("channel.preview")}</option>
            </SelectField>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="release-mode">{t("channel.mode")}</Label>
            <SelectField
              id="release-mode"
              value={mode}
              disabled={command.isPending}
              onChange={(e) => {
                selectMode(e.target.value);
                setTarget("");
              }}
            >
              <option value="automatic">{t("channel.auto")}</option>
              <option value="manual">{t("channel.manual")}</option>
            </SelectField>
          </div>
        </div>
        <p className="text-muted-foreground">
          {t(
            channel === "preview"
              ? "channel.previewHelp"
              : "channel.stableHelp",
          )}
        </p>
        {mode === "manual" ? (
          <div className="grid gap-2">
            <Label htmlFor="release-approval">{t("channel.approval")}</Label>
            <Input
              id="release-approval"
              disabled={command.isPending}
              value={target}
              aria-invalid={invalid}
              maxLength={49}
              onChange={(e) => setTarget(e.target.value)}
            />
            {invalid && (
              <p role="alert" className="text-destructive">
                {t("channel.invalid")}
              </p>
            )}
            <p className="text-muted-foreground">{t("channel.manualHelp")}</p>
          </div>
        ) : (
          <p className="text-muted-foreground">{t("channel.autoHelp")}</p>
        )}
        <Button
          disabled={invalid || !changed || command.isPending}
          onClick={() =>
            command.mutate({
              method: "PUT",
              path: "/admin/site-upgrade/channel",
              input: input.data,
            })
          }
        >
          {t(approved ? "channel.confirm" : "patch.save")}
        </Button>
        <Feedback error={command.error} />
      </section>
    </div>
  );
}
function PatchSettings({ policy }: { policy: PatchPolicy }) {
  const { t, i18n } = useTranslation();
  const command = useCircleCommand(patchPolicySchema);
  const [hour, setHour] = useState(String(policy.hour_utc ?? "off"));
  const changed = hour !== String(policy.hour_utc ?? "off");
  const date = siteDateTimeFormat(i18n.language, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const next = new Date();
  if (hour !== "off") {
    if (next.getUTCHours() >= Number(hour))
      next.setUTCDate(next.getUTCDate() + 1);
    next.setUTCHours(Number(hour), 0, 0, 0);
  }
  const time = (h: number) => String(h % 24).padStart(2, "0") + ":00";
  return (
    <section className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">{t("patch.title")}</h2>
      <p className="text-muted-foreground">{t("patch.help")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid flex-1 min-w-48 gap-2">
          <Label htmlFor="patch-window">{t("patch.window")}</Label>
          <SelectField
            id="patch-window"
            value={hour}
            disabled={command.isPending}
            onChange={(e) => setHour(e.target.value)}
          >
            <option value="off">{t("patch.off")}</option>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={String(h)}>
                {time(h) + " – " + time(h + 1) + " UTC"}
              </option>
            ))}
          </SelectField>
        </div>
        <Button
          type="button"
          disabled={!changed || command.isPending}
          onClick={() =>
            command.mutate({
              method: "PUT",
              path: "/admin/site-upgrade/patches",
              input: {
                revision: policy.revision,
                hour_utc: hour === "off" ? null : Number(hour),
              },
            })
          }
        >
          {t("patch.save")}
        </Button>
      </div>
      <p className="text-muted-foreground" role="status">
        {hour === "off"
          ? t(changed ? "patch.disable" : "patch.disabled")
          : t(changed ? "patch.preview" : "patch.next", {
              time: date.format(next),
            })}
      </p>
      <Feedback error={command.error} />
    </section>
  );
}
export default function Updates() {
  const { t, i18n } = useTranslation();
  const path = "/admin/site-upgrade";
  const q = useCircleQuery(
    path,
    siteUpgradeSchema,
    "",
    (data) => (data?.receipt?.state === "running" ? 10000 : false),
    { refetchOnWindowFocus: "always" },
  );
  const start = useCircleCommand(siteUpgradeSchema);
  const data = q.data,
    receipt = data?.receipt,
    plan = data?.plan;
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const manual =
    "https://github.com/Revolution1/palsproxy/blob/main/docs/self-hosting.md#" +
    ((plan ?? receipt?.plan)?.worker_sha256
      ? "独立升级-worker"
      : "站点所有者确认升级");
  return (
    <section className="mx-auto max-w-3xl space-y-5 text-sm">
      <Link
        to="/admin/site"
        className="inline-flex items-center gap-2 text-muted-foreground hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("circle.site")}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("siteUpgrade.title")}
        </h1>
        <Button
          variant="outline"
          disabled={q.isFetching || start.isPending}
          onClick={() => void q.refetch()}
        >
          <RefreshCw
            className={q.isFetching ? "motion-safe:animate-spin" : ""}
            aria-hidden
          />
          {t("siteUpgrade.refresh")}
        </Button>
      </div>
      <QueryView query={q} layout="form">
        {data?.upstream && (
          <ReleaseSettings
            key={data.upstream.policy.revision ?? "initial"}
            site={data.upstream}
          />
        )}
        {data && !data.upstream && (
          <div className="space-y-4 leading-relaxed">
            <div className="grid items-center gap-4 rounded-xl border bg-card p-5 sm:grid-cols-[1fr_auto_1fr]">
              <div className="space-y-2">
                <h2 className="font-medium text-muted-foreground">
                  {t("siteUpgrade.serving")}
                </h2>
                {data.current ? (
                  <Versions pair={data.current} />
                ) : (
                  t("siteUpgrade.noVersion")
                )}
              </div>
              {(plan || receipt) && (
                <>
                  <ArrowRight
                    className="size-5 rotate-90 text-muted-foreground sm:rotate-0"
                    aria-hidden
                  />
                  <div className="space-y-2">
                    <h2 className="font-medium text-muted-foreground">
                      {t(
                        plan ? "siteUpgrade.target" : "siteUpgrade.lastTarget",
                      )}
                    </h2>
                    <Versions pair={(plan ?? receipt!.plan).target} />
                  </div>
                </>
              )}
            </div>
            {receipt && (
              <section
                className="space-y-3 rounded-xl border bg-card p-5"
                role="status"
              >
                <h2
                  className={
                    receipt.state === "unknown" || receipt.state === "failed"
                      ? "font-semibold text-warning"
                      : "font-semibold"
                  }
                >
                  {receipt.automatic && t("patch.title") + " · "}
                  {t("siteUpgrade." + receipt.state)}
                </h2>
                <p>
                  {t("siteUpgrade.step")} · {t("siteUpgrade." + receipt.step)}
                </p>
                <p>
                  {t("siteUpgrade.db")} · {t("siteUpgrade." + receipt.database)}
                </p>
                {receipt.reason && (
                  <p className="break-words">
                    {t(
                      receipt.plan.worker_sha256 &&
                        receipt.state === "failed" &&
                        receipt.reason === "cutover"
                        ? "siteUpgrade.original"
                        : "siteUpgrade.reason." + receipt.reason,
                    )}{" "}
                    <code className="text-xs">{receipt.reason}</code>
                  </p>
                )}
                {receipt.backup_sha256 && (
                  <p className="break-all font-mono text-xs">
                    {t("siteUpgrade.digest")} · {receipt.backup_sha256}
                  </p>
                )}
                <p className="text-muted-foreground">
                  {t(
                    receipt.plan.worker_sha256 && receipt.state === "unknown"
                      ? "siteUpgrade.inspect"
                      : receipt.plan.worker_sha256 && receipt.state === "failed"
                        ? "siteUpgrade.stopped"
                        : "siteUpgrade." + receipt.state + "Help",
                  )}
                </p>
                <p className="break-all text-xs text-muted-foreground">
                  {date.format(new Date(receipt.updated_at))} · {receipt.id}
                </p>
                {receipt.state !== "succeeded" && (
                  <a
                    className="underline underline-offset-4"
                    href="https://dash.cloudflare.com/"
                    rel="noreferrer"
                    target="_blank"
                  >
                    {t("siteUpgrade.console")}
                  </a>
                )}
              </section>
            )}
            {plan ? (
              <section className="space-y-4 rounded-xl border bg-card p-5">
                <h2 className="font-semibold">{t("siteUpgrade.impact")}</h2>
                <p>
                  {t(
                    plan.worker_sha256
                      ? "siteUpgrade.independent"
                      : plan.target.panel.commit === plan.source.panel.commit
                        ? "siteUpgrade.agent"
                        : "siteUpgrade.panel",
                  )}
                </p>
                <p className="text-muted-foreground">
                  {t("siteUpgrade.consent")}
                </p>
                <Button
                  disabled={start.isPending || q.isFetching || q.isError}
                  onClick={() =>
                    start.mutate(
                      { path, input: plan },
                      { onSettled: () => void q.refetch() },
                    )
                  }
                >
                  {t(
                    start.isPending
                      ? "siteUpgrade.starting"
                      : "siteUpgrade.confirm",
                  )}
                </Button>
              </section>
            ) : (
              data.status !== "busy" && (
                <p className="text-muted-foreground">
                  {t("siteUpgrade." + data.status)}
                </p>
              )
            )}
            {data.manual_reason && <p>{t("takeover." + data.manual_reason)}</p>}
            <Feedback error={start.error} />
            {data.patch_policy && (
              <>
                {plan && data.patch_policy.hour_utc !== null && (
                  <p className="text-muted-foreground">
                    {t(
                      data.patch_eligible && receipt?.state !== "failed"
                        ? "patch.eligible"
                        : "patch.manual",
                    )}
                  </p>
                )}
                <PatchSettings
                  key={data.patch_policy.revision ?? "initial"}
                  policy={data.patch_policy}
                />
              </>
            )}
            <a
              className="inline-block underline underline-offset-4"
              href={manual}
              rel="noreferrer"
              target="_blank"
            >
              {t("release.upgradeGuide")}
            </a>
          </div>
        )}
      </QueryView>
    </section>
  );
}
