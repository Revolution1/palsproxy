import { siteDateTimeFormat } from "../../i18n";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { nodeHealthSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { HelpTip } from "../../components/help-tip";
import { useMachineClock } from "./clock";
export function NodeHealth({
  machineId,
  nodeId,
}: {
  machineId: string;
  nodeId: string;
}) {
  const { t, i18n } = useTranslation(),
    query = useCircleQuery(
      `/machines/${machineId}/nodes/${nodeId}/health`,
      nodeHealthSchema,
    ),
    now = Math.max(useMachineClock(), Date.now()),
    data = query.data;
  const expired =
    data &&
    (now > Date.parse(data.valid_until) || now < Date.parse(data.observed_at));
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  return (
    <section
      className="panel flex min-w-0 flex-col gap-4"
      aria-label={t("nodeHealth.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2">
          {t("nodeHealth.title")}
          <HelpTip label={t("nodeHealth.title")}>
            {t("nodeHealth.hint")}
          </HelpTip>
        </h2>
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t("machines.refresh")}
        </Button>
      </div>
      <QueryView query={query}>
        {data && !query.isError && (
          <>
            <p className="text-sm">
              {t("nodeHealth.overall." + (expired ? "expired" : data.overall))}
            </p>
            <ul className="m-0! grid list-none gap-3 p-0! sm:grid-cols-2">
              {data.layers.map((row) => {
                const state =
                  expired &&
                  ["reported", "pending", "failed", "warning"].includes(
                    row.state,
                  )
                    ? "stale"
                    : row.state;
                return (
                  <li key={row.layer} className="min-w-0 rounded-lg border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">
                        {t("nodeHealth.layers." + row.layer)}
                      </h3>
                      <Badge
                        variant={state === "failed" ? "destructive" : "outline"}
                      >
                        {t("nodeHealth.states." + state)}
                      </Badge>
                    </div>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {t("nodeHealth.descriptions." + row.layer)}
                    </p>
                    {row.sampled_at && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {date.format(new Date(row.sampled_at))}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link to={`/machines/${machineId}?tab=overview&setup=1`}>
                  {t("nodeHealth.setup")}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link
                  to={`/machines/${machineId}/nodes/${nodeId}?tab=connection`}
                >
                  {t("nodeHealth.connection")}
                </Link>
              </Button>
            </div>
          </>
        )}
      </QueryView>
    </section>
  );
}
