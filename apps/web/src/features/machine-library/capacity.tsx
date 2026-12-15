import { useEffect } from "react";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { Button } from "../../components/ui/button";
import { agentCapacitySchema } from "@palsproxy/contracts";
import { useTranslation } from "react-i18next";
import { Alert, AlertTitle, AlertDescription } from "../../components/ui/alert";
import { useCircleQuery } from "../circle/hooks";
export function AgentCapacityNotice({
  onFull,
}: { onFull?: (full: boolean) => void } = {}) {
  const { t, i18n } = useTranslation();
  const q = useCircleQuery(
    "/machines/capacity",
    agentCapacitySchema,
    "",
    () => 60_000,
  );
  const n = new Intl.NumberFormat(i18n.language);
  useEffect(() => {
    onFull?.(q.data?.recommended_max_agents !== null && q.data?.remaining_agents === 0);
  }, [q.data, onFull]);
  if (q.isPending)
    return (
      <div
        className="h-24 animate-pulse rounded-lg bg-muted motion-reduce:animate-none"
        aria-label={t("agentCapacity.loading")}
      />
    );
  if (q.isError)
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("agentCapacity.unavailable")}</AlertTitle>
        <AlertDescription>
          {t("agentCapacity.unavailableHint")}
        </AlertDescription>
      </Alert>
    );
  const c = q.data!;
  if (c.basis === "configured_limit") {
    if (c.recommended_max_agents === null) return null;
    return (
      <Alert className="mb-4" variant={c.remaining_agents === 0 ? "destructive" : "default"}>
        <AlertTitle>{t("agentCapacity.configured", {
          max: n.format(c.recommended_max_agents),
          remaining: n.format(c.remaining_agents!),
        })}</AlertTitle>
        {c.remaining_agents === 0 && <AlertDescription>{t("agentCapacity.full")}</AlertDescription>}
      </Alert>
    );
  }
  return (
    <Alert
      className="mb-4"
      variant={
        c.recommended_max_agents !== null &&
        (c.remaining_agents === 0 || c.workload_exceeds_reference)
          ? "destructive"
          : "default"
      }
    >
      <AlertTitle>{t("agentCapacity." + c.profile)}</AlertTitle>
      <AlertDescription className="space-y-2">
        {c.recommended_max_agents !== null && (
          <>
            <p>
              {t("agentCapacity.count", {
                max: n.format(c.recommended_max_agents!),
                paired: n.format(c.paired_agents),
                reserved: n.format(c.reserved_agents),
                remaining: n.format(c.remaining_agents!),
              })}
            </p>
            <p>{t("agentCapacity.shortBasis")}</p>
            {c.database_budget_enabled && <p>{t("agentCapacity.ledger",{writes:n.format(c.reference_daily_ledger_write_rows),requests:n.format(c.reference_daily_ledger_requests)})}</p>}
            {c.remaining_agents === 0 && <p>{t("agentCapacity.full")}</p>}
            {c.workload_exceeds_reference && (
              <p>{t("agentCapacity.workload")}</p>
            )}
          </>
        )}
        {c.recommended_max_agents !== null ? (
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="link" className="h-auto p-0">
                {t("agentCapacity.details")}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-2 pt-2">
              <p>
                {t("agentCapacity.basis", {
                  writes: n.format(c.reference_daily_write_rows),
                  reads: n.format(c.reference_daily_read_rows),
                  requests: n.format(c.reference_daily_requests),
                  headroom: n.format(c.headroom_percent),
                })}
              </p>
              <p>{t("agentCapacity.caveat")}</p>
            </CollapsibleContent>
          </Collapsible>
        ) : (
          <p>
            {t(
              "agentCapacity." +
                (c.profile === "unconfigured" ? "configure" : "caveat"),
            )}
          </p>
        )}
      </AlertDescription>
    </Alert>
  );
}
