import { currentMachineCertificateSummary } from "@palsproxy/contracts";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Machine } from "@palsproxy/contracts";
import {
  statusIcon,
  statusText as toneText,
} from "../../components/status-badge";
import { HelpTip } from "../../components/help-tip";
import { Button } from "../../components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "../../components/ui/sheet";
import { attentionTone, MachineAttention } from "./attention";
import { machineControlAttention } from "./attention-model";

/** Detailed queries mount only after opening the sheet, keeping list loading bounded. */
export function MachineAttentionSummary({
  notice,
  machine,
  now,
  refreshMachine,
}: {
  notice?: "heartbeat.failed" | "heartbeat.checking";
  machine: Machine;
  now: number;
  refreshMachine: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const statusText = notice ? t(notice) : undefined;
  const issue = machineControlAttention(machine, now);
  const summary = machine.certificate_summary
    ? currentMachineCertificateSummary(machine.certificate_summary, now)
    : null;
  const categories = [
    "unknown_settings",
    "unknown",
    "expired",
    "expiring",
    "retained",
    "not_yet_valid",
  ] as const;
  const alerts = summary
    ? categories
        .filter((key) => summary[key] > 0)
        .map((key) => ({
          count: summary[key],
          text: t("machineAttention.summary." + key, { count: summary[key] }),
        }))
    : [];
  const control =
    statusText ??
    (issue ? t("machineAttention.reasons." + issue.reason) : null);
  const alertCount = alerts.reduce((sum, alert) => sum + alert.count, 0);
  const controlTone = attentionTone(notice ?? issue?.reason);
  const invalid = summary && (summary.expired > 0 || summary.not_yet_valid > 0);
  const tone =
    invalid || controlTone === "error"
      ? "error"
      : alertCount
        ? "warning"
        : controlTone;
  const Icon = statusIcon[tone];
  const label =
    [
      statusText ?? (issue && t("machineInventory.action." + issue.reason)),
      alertCount
        ? t(
            invalid
              ? "machineInventory.invalidCerts"
              : "machineInventory.certs",
            { count: alertCount },
          )
        : null,
    ]
      .filter(Boolean)
      .join(" · ") || t("machineInventory.clear");
  const explanation = [
    control ?? t("machineAttention.clearControl"),
    ...alerts.map((alert) => alert.text),
    t("machineAttention.hint"),
  ].join("\n");
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] justify-items-start gap-0.5 text-sm">
      <div className="flex min-w-0 max-w-full items-center gap-1">
        <HelpTip
          label={t("machineAttention.title") + " · " + label}
          trigger={
            <span
              className={`inline-flex min-w-0 items-center gap-1 ${toneText[tone]}`}
            >
              {Icon && <Icon aria-hidden className="size-3.5" />}
              <span className="text-balance break-keep">{label}</span>
            </span>
          }
        >
          {explanation}
        </HelpTip>
        {issue && !statusText && (
          <Button
            asChild
            size="icon-xs"
            variant="ghost"
            className={toneText[controlTone]}
          >
            <Link
              to={issue.path}
              title={control ?? undefined}
              aria-label={control ?? undefined}
            >
              <ArrowUpRight aria-hidden />
            </Link>
          </Button>
        )}
      </div>
      <Sheet>
        <SheetTrigger asChild>
          <Button
            variant="link"
            size="xs"
            className={`server-inspect h-auto gap-1 px-0 has-[>svg]:px-0 ${alertCount ? "text-info" : "text-muted-foreground"}`}
            aria-label={t("machineAttention.inspect", { name: machine.name })}
          >
            {t("machineAttention.checks")}
            <ChevronRight aria-hidden />
          </Button>
        </SheetTrigger>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{machine.name}</SheetTitle>
            <SheetDescription>
              {t("machineAttention.onDemand")}
            </SheetDescription>
          </SheetHeader>
          <div className="p-4">
            <MachineAttention
              statusText={statusText}
              machine={machine}
              now={now}
              refreshMachine={refreshMachine}
            />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
