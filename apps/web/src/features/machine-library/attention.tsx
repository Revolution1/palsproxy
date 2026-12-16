import type { Notice } from "./setup-state-badge";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronRight, RefreshCw } from "lucide-react";
import {
  nodesResponseSchema,
  machineCertificatesSchema,
  type Machine,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";
import {
  statusIcon,
  statusText as toneText,
} from "../../components/status-badge";
import { machineAttention } from "./attention-model";
export function attentionTone(reason?: string) {
  if (!reason) return "secondary";
  if (
    ["failed", "revoked", "certificateExpired", "certificateFuture"].includes(
      reason,
    )
  )
    return "error";
  if (["applying", "pausePending", "heartbeat.checking"].includes(reason))
    return "info";
  return "warning";
}

export function MachineAttention({
  notice,
  machine,
  now,
  refreshMachine,
}: {
  notice?: Notice;
  machine: Machine;
  now: number;
  refreshMachine: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const nodes = useCircleQuery(
    `/machines/${machine.id}/nodes`,
    nodesResponseSchema,
  );
  const certificates = useCircleQuery(
    `/machines/${machine.id}/certificates`,
    machineCertificatesSchema,
  );
  const ready =
    nodes.data && certificates.data && !nodes.isError && !certificates.isError;
  const items = ready
    ? machineAttention(machine, nodes.data!, certificates.data!, now)
    : [];
  return (
    <section
      className="panel min-w-0 flex flex-col gap-4"
      aria-label={t("machineAttention.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>{t("machineAttention.title")}</h2>
        <Button
          variant="ghost"
          disabled={nodes.isFetching || certificates.isFetching}
          onClick={() => {
            void refreshMachine();
            void nodes.refetch();
            void certificates.refetch();
          }}
        >
          <RefreshCw aria-hidden />
          {t("machineAttention.refreshItems")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("machineAttention.hint")}
      </p>
      <QueryView query={nodes}>
        <QueryView query={certificates}>
          {notice ? (
            <p className="text-sm text-muted-foreground">
              {t("heartbeat.hint")}
            </p>
          ) : (
            ready &&
            (items.length ? (
              <ul className="m-0! list-none divide-y p-0!">
                {items.map((item) => {
                  const tone = attentionTone(item.reason);
                  const Icon = statusIcon[tone];
                  return (
                    <li key={item.id}>
                      <Link
                        to={item.path}
                        className="flex min-w-0 items-center gap-3 rounded-md py-4 hover:bg-muted focus-visible:outline-2"
                      >
                        {Icon && (
                          <Icon
                            className={`size-4 shrink-0 ${toneText[tone]}`}
                            aria-hidden
                          />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block break-words font-medium">
                            {item.name}
                          </span>
                          <span className={`block text-sm ${toneText[tone]}`}>
                            {t("machineAttention.reasons." + item.reason)}
                          </span>
                        </span>
                        <ChevronRight className="size-4 shrink-0" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm">{t("machineAttention.empty")}</p>
            ))
          )}
        </QueryView>
      </QueryView>
    </section>
  );
}
