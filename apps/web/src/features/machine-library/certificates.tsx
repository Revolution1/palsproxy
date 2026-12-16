import { CertificateApplication } from "./certificate-application";
import type { nodeDetailSchema, z } from "@palsproxy/contracts";
import { siteDateTimeFormat } from "../../i18n";
import { useQueryClient } from "@tanstack/react-query";
import { CertificateDeployment } from "./certificate-deployment";
import { useTranslation } from "react-i18next";
import { machineCertificatesSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import { StatusBadge } from "../../components/status-badge";
import { Radio, TriangleAlert } from "lucide-react";
import { HelpTip } from "../../components/help-tip";
import { useObservationClock } from "./observation-clock";
export function MachineCertificates({
  machineId,
  nodeId,
  node,
  standalone = false,
}: {
  machineId: string;
  nodeId?: string;
  node?: z.infer<typeof nodeDetailSchema>["node"];
  standalone?: boolean;
}) {
  const cache = useQueryClient();
  const { t, i18n } = useTranslation(),
    query = useCircleQuery(
      "/machines/" + machineId + "/certificates",
      machineCertificatesSchema,
    ),
    now = useObservationClock(query.refetch);
  const certificates =
    query.data?.items.filter((item) => !nodeId || item.node_id === nodeId) ??
    [];
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <section
      aria-label={t("certificates.title")}
      className={
        standalone
          ? "panel min-w-0 max-w-full space-y-4"
          : "min-w-0 max-w-full space-y-3 mt-6 border-t pt-4"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <h3>
          {t("certificates.title")}
          <HelpTip label={t("certificates.title")}>
            {t("certificates.hint")}
          </HelpTip>
        </h3>
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => {
            void query.refetch();
            if (nodeId)
              void cache.refetchQueries({
                type: "active",
                predicate: (entry) =>
                  typeof entry.queryKey[2] === "string" &&
                  entry.queryKey[2].startsWith(
                    `/machines/${machineId}/nodes/${nodeId}/certificate-tasks`,
                  ),
              });
          }}
        >
          {t("machines.refresh")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t(nodeId ? "certificates.summary" : "certificates.serverSummary")}
      </p>
      {node && <CertificateApplication machineId={machineId} node={node} />}
      {nodeId && (
        <CertificateDeployment machineId={machineId} nodeId={nodeId} />
      )}
      <QueryView query={query}>
        {!query.isError && query.data?.sampled_at && (
          <p className="text-sm text-muted-foreground">
            {t("machineUsage.sampled")}:{" "}
            {date.format(new Date(query.data.sampled_at))}
          </p>
        )}
        {!query.isError && certificates.length ? (
          certificates.map((item) => {
            const cert = item.certificate;
            return (
              <article
                key={item.node_id}
                className="min-w-0 space-y-3 border-t pt-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-medium [overflow-wrap:anywhere]">
                    {item.node_name}
                  </h4>
                  <CertificateStatus
                    item={item}
                    validUntil={query.data?.valid_until}
                    now={now}
                  />
                </div>
                {cert?.reload_state === "retained_previous" && (
                  <Alert className="border-warning/20 bg-warning-soft text-warning">
                    <TriangleAlert aria-hidden />
                    <AlertDescription className="text-warning">
                      {t("certificates.retained")}
                    </AlertDescription>
                  </Alert>
                )}
                {cert ? (
                  <>
                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm [&_dt]:text-muted-foreground">
                      <dt>{t("certificates.name")}</dt>
                      <dd className="break-all">{cert.server_name}</dd>
                      <dt>{t("certificates.from")}</dt>
                      <dd>{date.format(new Date(cert.not_before))}</dd>
                      <dt>{t("certificates.until")}</dt>
                      <dd>{date.format(new Date(cert.not_after))}</dd>
                      <dt>{t("certificates.trust")}</dt>
                      <dd>{t("certificates." + cert.trust_store)}</dd>
                      <dt>{t("certificates.fingerprint")}</dt>
                      <dd className="break-all font-mono text-xs">
                        {cert.fingerprint_sha256}
                      </dd>
                    </dl>
                    {cert.trust_store === "local" && (
                      <p className="text-sm text-muted-foreground">
                        {t("certificates.localHint")}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t("certificates.missing")}
                  </p>
                )}
              </article>
            );
          })
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("certificates.missing")}
          </p>
        )}
      </QueryView>
    </section>
  );
}

type Observation = z.infer<typeof machineCertificatesSchema>["items"][number];

export function CertificateStatus({
  item,
  validUntil,
  now,
  compact = false,
}: {
  item: Observation;
  validUntil?: string | null;
  now: number;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const cert = item.certificate,
    state =
      item.observation_state === "current" &&
      (!validUntil || Date.parse(validUntil) <= now)
        ? "stale"
        : item.observation_state;
  const validity = !cert
    ? "unknown"
    : Date.parse(cert.not_after) < now
      ? "expired"
      : Date.parse(cert.not_before) > now
        ? "not_yet_valid"
        : item.validity;
  return (
    <>
      <StatusBadge
        tone={state === "current" ? "info" : "warning"}
        icon={state === "current" ? Radio : undefined}
      >
        {t("certificates." + state)}
      </StatusBadge>
      <StatusBadge
        tone={
          validity === "valid"
            ? state === "current"
              ? "success"
              : "secondary"
            : validity === "unknown"
              ? "warning"
              : "error"
        }
      >
        {t("certificates." + validity)}
      </StatusBadge>
      {compact && cert?.reload_state === "retained_previous" && (
        <StatusBadge tone="warning">{t("monitorView.retained")}</StatusBadge>
      )}
    </>
  );
}
