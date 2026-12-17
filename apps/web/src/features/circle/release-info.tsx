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

export function ReleaseInfo() {
  const { t, i18n } = useTranslation();
  const { data, isPending, isError } = useCircleQuery(
    "/capabilities",
    releaseSchema,
  );
  const build = __PP_BUILD__;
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
        <Badge variant="secondary">{t("release." + build.channel)}</Badge>
      </div>
      <dl className="space-y-3">
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="text-muted-foreground">PalsProxy</dt>
          <dd className="font-mono">v{build.version}</dd>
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
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="text-muted-foreground">{t("release.agent")}</dt>
          <dd>
            {build.agent_version ? (
              <span className="font-mono">v{build.agent_version}</span>
            ) : (
              t("release.unbundled")
            )}
          </dd>
        </div>
      </dl>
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
      <div className="space-y-3 border-t pt-4">
        <h3 className="font-medium">{t("release.changes")}</h3>
        {notes.map((entry, index) => (
          <div key={entry.version} className="space-y-2">
            {notes.length > 1 && (
              <p className="font-mono text-xs">v{entry.version}</p>
            )}
            <ul className="list-disc space-y-1.5 pl-4 leading-relaxed text-muted-foreground">
              {entry.en.map((_, n) => (
                <li key={n}>{t(`release.notes.${index}.${n}`)}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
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
