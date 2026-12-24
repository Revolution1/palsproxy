import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ExternalLink, RefreshCw } from "lucide-react";
import {
  canUpgrade,
  recommendedDeployment,
  recommendationsSchema,
  recommendationsURL,
  samePair,
} from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";

function useRecommendation() {
  return useQuery({
    queryKey: ["upstream-recommendation"],
    enabled: false,
    networkMode: "always",
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const timeout = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
      async function read(path: string) {
        const response = await fetch(path, {
          signal: timeout,
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          redirect: "error",
        });
        if (!response.ok) throw Error("Version lookup failed");
        return response.json();
      }
      const data = recommendationsSchema.parse(await read(recommendationsURL));
      const target = recommendedDeployment(data);
      const build = __PP_BUILD__;
      if (build.channel !== "stable" || build.dirty || !build.agent_version)
        return { target, status: "previewBuild" as const };
      const [api, agent] = await Promise.all([
        read("/api/v1/capabilities"),
        read("/downloads/agent/release.json"),
      ]);
      if (
        api.release !== build.version ||
        api.bundled_agent_version !== build.agent_version ||
        agent.channel !== "stable" ||
        agent.version !== build.agent_version ||
        agent.commit !== (build.agent_commit ?? build.commit)
      )
        throw Error("Inconsistent site version");
      const current = { panel: build, agent };
      const withdrawn = data.deployments.find(
        (d) => d.withdrawn && samePair(d, current),
      )?.withdrawn;
      const status = !target
        ? "paused"
        : samePair(current, target)
          ? "current"
          : canUpgrade(current, target, target)
            ? target.panel.commit === build.commit
              ? "agentUpdate"
              : "upgrade"
            : "review";
      return { target, status, withdrawn } as const;
    },
  });
}

export function RecommendedRelease() {
  const { t, i18n } = useTranslation();
  const { data, isFetching, isError, refetch } = useRecommendation();
  const target = data?.target;
  return (
    <div className="grid min-w-0 gap-2 text-sm">
      <Button
        type="button"
        variant="outline"
        disabled={isFetching}
        onClick={() => void refetch()}
      >
        <RefreshCw
          aria-hidden
          className={isFetching ? "motion-safe:animate-spin" : ""}
        />
        {t(
          isFetching
            ? "release.checking"
            : isError
              ? "release.checkAgain"
              : "release.checkRecommended",
        )}
      </Button>
      {isError && !isFetching ? (
        <p role="status" className="text-muted-foreground">
          {t("release.lookupFailed")}
        </p>
      ) : (
        !isFetching &&
        data && (
          <div
            role="status"
            className="grid gap-2 rounded-md bg-muted/60 p-3 leading-relaxed"
          >
            {data.withdrawn && (
              <p className="text-destructive">
                {t("release.withdrawn")}{" "}
                {data.withdrawn[i18n.language === "en" ? "en" : "zh-CN"]}
              </p>
            )}
            {target && (
              <div className="font-medium">
                {t("release.recommendedPair", {
                  panel: target.panel.version,
                  agent: target.agent.version,
                })}
              </div>
            )}
            <div className="text-muted-foreground">
              {t("release." + (target ? data.status : "paused"))}
            </div>
            {target && data.status !== "current" && (
              <a
                className="inline-flex w-fit items-center gap-1 underline underline-offset-4"
                href="https://github.com/Revolution1/palsproxy/blob/main/docs/self-hosting.md#跟随稳定部署"
                rel="noreferrer"
                target="_blank"
              >
                {t("release.upgradeGuide")}
                <ExternalLink className="size-3" aria-hidden />
              </a>
            )}
          </div>
        )
      )}
    </div>
  );
}
