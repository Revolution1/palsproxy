import { currentMachineCertificateSummary } from "@palsproxy/contracts";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Machine } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "../../components/ui/sheet";
import { MachineAttention } from "./attention";
import { machineControlAttention } from "./attention-model";

/** Detailed queries mount only after opening the sheet, keeping list loading bounded. */
export function MachineAttentionSummary({
  statusText,
  machine,
  now,
  refreshMachine,
}: {
  statusText?: string;
  machine: Machine;
  now: number;
  refreshMachine: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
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
  return (
    <div className="max-w-sm space-y-2 text-sm">
      {statusText ? <p>{statusText}</p> : issue ? (
        <Link
          to={issue.path}
          className="block text-foreground underline underline-offset-4"
        >
          {t("machineAttention.reasons." + issue.reason)}
        </Link>
      ) : (
        <p className="m-0! text-muted-foreground">
          {t("machineAttention.clearControl")}
        </p>
      )}
      {summary && (
        <ul className="m-0! list-none space-y-1 p-0! text-muted-foreground">
          {categories
            .filter((category) => summary[category] > 0)
            .map((category) => (
              <li key={category}>
                {t("machineAttention.summary." + category, {
                  count: summary[category],
                })}
              </li>
            ))}
        </ul>
      )}
      <Sheet>
        <SheetTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            aria-label={t("machineAttention.inspect", { name: machine.name })}
          >
            {t("machineAttention.checks")}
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
