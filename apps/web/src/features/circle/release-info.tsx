import { Link } from "react-router-dom";
import { RecommendedRelease } from "../instance/recommended-release";
import { useAvailableUpdate, updateVersion } from "./available-update";
import { History, ChevronRight, RefreshCw, ArrowUpCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../components/ui/dialog";
import { useTranslation } from "react-i18next";
import { capabilitiesSchema, siteRolloutSchema } from "@palsproxy/contracts";
import { Badge } from "../../components/ui/badge";
import { Skeleton } from "../../components/ui/skeleton";
import { siteDateTimeFormat } from "../../i18n";
import notes from "../../i18n/release-notes.json";
import { useCircleCommand, useCircleQuery } from "./hooks";
import { Button } from "../../components/ui/button";
import { Feedback } from "./common";

const releaseSchema = capabilitiesSchema
  .pick({ release: true, uploaded_at: true })
  .strip();

export function ReleaseInfo({ owner = false }: { owner?: boolean }) {
  const { t, i18n } = useTranslation();
  const { data, isPending, isError } = useCircleQuery(
    "/capabilities",
    releaseSchema,
  );
  const build = __PP_BUILD__;
  const query = useAvailableUpdate(owner);
  const result = query.data;
  const failed = query.isError || result?.source === "unavailable";
  const version = failed ? null : updateVersion(result);
  const recommendation = result?.source === "recommended" ? result : null;
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  return (
    <section
      aria-label={t("release.title")}
      className="space-y-4 rounded-xl border bg-card p-5 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{t("release.title")}</h2>
        <Dialog>
          <DialogTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-mr-2 text-muted-foreground"
            >
              <History aria-hidden />
              {t("release.changes")}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl" aria-describedby={undefined}>
            <DialogHeader>
              <DialogTitle>{t("release.changes")}</DialogTitle>
            </DialogHeader>
            <div
              tabIndex={0}
              role="region"
              aria-label={t("release.changes")}
              className="max-h-[min(65dvh,36rem)] min-w-0 divide-y overflow-y-auto overscroll-contain pr-3 text-sm"
            >
              {notes.map((entry, index) => (
                <section
                  key={entry.version}
                  className="space-y-2 py-4 first:pt-0 last:pb-0"
                >
                  <h3 className="flex items-center gap-2 font-mono font-medium">
                    v{entry.version}
                    {entry.version === build.version && (
                      <Badge variant="secondary" className="font-sans">
                        {t("release.running")}
                      </Badge>
                    )}
                  </h3>
                  <ul className="list-disc space-y-1.5 pl-5 leading-relaxed text-muted-foreground">
                    {entry.en.map((_, n) => (
                      <li key={n}>{t(`release.notes.${index}.${n}`)}</li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      </div>
      <div className="flex items-center gap-3">
        <img
          src="/brand/palsproxy-icon.svg"
          alt=""
          width="40"
          height="40"
          className="rounded-xl"
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">PalsProxy</span>
            <Badge variant="secondary">{t("release." + build.channel)}</Badge>
          </div>
          <div className="break-all font-mono text-lg font-medium">
            v{build.version}
          </div>
        </div>
      </div>
      <dl className="grid gap-2 border-y py-3 text-xs leading-5">
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="text-muted-foreground">{t("release.agent")}</dt>
          <dd className="font-mono">
            {build.agent_version
              ? "v" + build.agent_version
              : t("release.unbundled")}
          </dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="text-muted-foreground">{t("release.commit")}</dt>
          <dd className="font-mono" title={build.commit}>
            {build.commit.slice(0, 12)}
            {build.dirty && (
              <span className="ml-2 font-sans text-muted-foreground">
                {t("release.dirty")}
              </span>
            )}
          </dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="text-muted-foreground">
            {t(data?.uploaded_at ? "release.uploaded" : "release.built")}
          </dt>
          <dd>
            {isPending ? (
              <Skeleton className="h-5 w-40" />
            ) : (
              date.format(new Date(data?.uploaded_at ?? build.built_at))
            )}
          </dd>
        </div>
      </dl>
      {!owner || result?.source === "unverified" ? (
        <RecommendedRelease />
      ) : (
        <div className="space-y-2">
          {recommendation?.withdrawn && (
            <p role="alert" className="text-destructive">
              {t("release.withdrawn")}{" "}
              {
                recommendation.withdrawn[
                  i18n.language === "en" ? "en" : "zh-CN"
                ]
              }
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <div role="status" className="min-w-0 break-words">
              {failed ? (
                t("updates.failed")
              ) : query.isPending ? (
                <Skeleton className="h-5 w-36" />
              ) : version ? (
                <span className="flex items-center gap-2 font-medium">
                  <ArrowUpCircle className="size-4 shrink-0" aria-hidden />
                  {t(
                    recommendation?.status === "agentUpdate"
                      ? "updates.newAgent"
                      : "updates.newVersion",
                    { version },
                  )}
                </span>
              ) : (
                <span className="text-muted-foreground">
                  {t(
                    recommendation
                      ? "release." + recommendation.status
                      : "updates.current",
                  )}
                </span>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("updates.refresh")}
              title={t("updates.refresh")}
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw
                aria-hidden
                className={query.isFetching ? "motion-safe:animate-spin" : ""}
              />
            </Button>
          </div>
        </div>
      )}
      {owner && (
        <Button
          asChild
          variant={version ? "default" : "outline"}
          className="w-full"
        >
          <Link to="/admin/updates">
            {t("siteUpgrade.title")}
            <ChevronRight aria-hidden className="ml-auto" />
          </Link>
        </Button>
      )}
      {build.agent_version && <RolloutControl />}
      {isError && (
        <p role="status" className="text-warning">
          {t("release.unavailable")}
        </p>
      )}
      {data && data.release !== build.version && (
        <p role="status" className="text-warning">
          {t("release.mismatch", { version: data.release })}
        </p>
      )}
    </section>
  );
}

function RolloutControl() {
  const { t } = useTranslation();
  const path = "/admin/agent-rollout";
  const query = useCircleQuery(path, siteRolloutSchema, "", () => 30_000);
  const resume = useCircleCommand(siteRolloutSchema);
  const paused = query.data;
  if (query.isError)
    return (
      <p role="status" className="text-warning">
        {t("rollout.unavailable")}
      </p>
    );
  if (paused?.state !== "paused")
    return resume.isSuccess ? (
      <p role="status">{t("rollout.resumed")}</p>
    ) : null;
  const { target, paused_at, reason, detail } = paused;
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <p className="font-medium">{t("rollout.title", { version: target })}</p>
      <p role="status" className="text-warning">
        {t("rollout." + (reason ?? "paused"))}
        {detail && " " + t("rollout.failure." + detail)}
      </p>
      {reason === "staging" && target && paused_at !== undefined && (
        <>
          <p className="text-muted-foreground">{t("rollout.beforeResume")}</p>
          <Button
            type="button"
            variant="outline"
            disabled={resume.isPending || query.isFetching}
            onClick={() =>
              resume.mutate({
                path: path + "/resume",
                input: { target, paused_at },
              })
            }
          >
            {t(resume.isPending ? "rollout.resuming" : "rollout.resume")}
          </Button>
          <Feedback error={resume.error} />
        </>
      )}
    </div>
  );
}
