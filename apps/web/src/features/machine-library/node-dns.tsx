import {siteDateTimeFormat} from "../../i18n";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  nodeDNSCheckSchema,
  nodeDNSObservationSchema,
} from "@palsproxy/contracts";
import { api, ApiError } from "../../lib/api";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { HelpTip } from "../../components/help-tip";
import { Feedback, QueryView } from "../circle/common";
import { useCircleQuery } from "../circle/hooks";
import { useMachineClock } from "./clock";

export function NodeDNS({
  machineId,
  nodeId,
  revision,
}: {
  machineId: string;
  nodeId: string;
  revision: number;
}) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const saved = useCircleQuery(
      `/machines/${machineId}/nodes/${nodeId}/dns-check`,
      nodeDNSObservationSchema,
    ),
    now = Math.max(useMachineClock(), Date.now());
  const check = useMutation({
    onSuccess: async () => {
      await saved.refetch();
      await client.invalidateQueries({
        predicate: (query) =>
          query.queryKey[2] ===
          `/machines/${machineId}/nodes/${nodeId}/dns-expectation`,
      });
    },
    mutationFn: async () => {
      const result = await api(
        "/api/v1/machines/" + machineId + "/nodes/" + nodeId + "/dns-check",
        nodeDNSCheckSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        },
      );
      if (result.node_revision !== revision)
        throw new ApiError("revision_conflict", "Node changed");
      return result;
    },
  });
  const result =
    !saved.isError && !check.isError ? saved.data?.observation : undefined;
  const state =
    saved.data?.node_revision !== revision
      ? "configuration_changed"
      : saved.data?.state === "current" &&
          saved.data.valid_until &&
          now >= Date.parse(saved.data.valid_until)
        ? "stale"
        : saved.data?.state;
  const number = new Intl.NumberFormat(i18n.language);
  return (
    <div className="flex min-w-0 flex-col gap-3 border-t pt-3">
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          disabled={check.isPending}
          onClick={() => check.mutate()}
        >
          {t(check.isPending ? "nodeDNS.checking" : "nodeDNS.check")}
        </Button>
        <HelpTip label={t("nodeDNS.check")}>{t("nodeDNS.hint")}</HelpTip>
      </div>
      <Feedback error={check.error} />
      <QueryView query={saved}>
        {!saved.isError &&
          !check.isError &&
          state &&
          (["stale", "configuration_changed"].includes(state) ? (
            <Alert>
              <AlertDescription>
                {t("nodeDNS.observationStates." + state)}
              </AlertDescription>
            </Alert>
          ) : (
            <p role="status" className="text-sm font-medium">
              {t("nodeDNS.observationStates." + state)}
            </p>
          ))}
        {result && (
          <div role="status" className="flex flex-col gap-3 text-sm">
            <p className="break-all">
              {result.host} ·{" "}
              {t("nodeDNS.checked", {
                time: siteDateTimeFormat(i18n.language, {
                  dateStyle: "medium",
                  timeStyle: "medium",
                }).format(new Date(result.checked_at)),
              })}
            </p>
            {result.mode === "literal" ? (
              <p>{t("nodeDNS.literal", { ip: result.literal_ip })}</p>
            ) : (
              <>
                <p className="text-muted-foreground">{t("nodeDNS.resolver")}</p>
                {result.results.map((item) => (
                  <div
                    key={item.type}
                    className="rounded-md border p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span>
                        {item.type === "A" ? "IPv4 · A" : "IPv6 · AAAA"}
                      </span>
                      <Badge variant="outline">
                        {t("nodeDNS." + item.state)}
                      </Badge>
                    </div>
                    {item.error && <p>{t("nodeDNS." + item.error)}</p>}
                    {item.records.map((record) => (
                      <p key={record.address} className="break-words">
                        {record.address} ·{" "}
                        {t("nodeDNS.ttl", {
                          seconds: number.format(record.ttl),
                        })}
                      </p>
                    ))}
                  </div>
                ))}
              </>
            )}
            <p className="text-muted-foreground">{t("nodeDNS.hint")}</p>
          </div>
        )}
      </QueryView>
    </div>
  );
}
