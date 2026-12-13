import { useEffect, useRef, useState } from "react";
import { useSearchParams, useLocation, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { machineSchema } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { MachineMonitoring } from "./monitoring";
import { MachinePicker } from "./picker";
export const monitorAnchor = "server-monitor";
export function MachineListMonitor({ fallbackId, choose }: {
  fallbackId?: string;
  choose: (id: string) => void;
}) {
  const { t } = useTranslation(),
    [search] = useSearchParams(),
    location = useLocation(),
    [open, setOpen] = useState(false);
  const id = search.get("monitor") || fallbackId;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (location.hash !== "#" + monitorAnchor || !heading.current) return;
    const target = heading.current;
    const trigger = document.activeElement;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
    return () => {
      if (trigger instanceof HTMLButtonElement && trigger.isConnected && target === document.activeElement)
        trigger.focus();
    };
  }, [location.hash, location.key]);
  return (
    <section
      className="mt-6 min-w-0 space-y-4"
      aria-label={t("machineListMonitor.title")}
    >
      <div className="panel flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 ref={heading} id={monitorAnchor} tabIndex={-1} className="scroll-mt-24">{t("machineListMonitor.title")}</h2>
          <Button variant="outline" onClick={() => setOpen(true)}>
            {t("machineListMonitor.choose")}
          </Button>
        </div>
        <p className="m-0! text-sm text-muted-foreground">
          {t("machineListMonitor.hint")}
        </p>
      </div>
      {id ? (
        <SelectedMonitor key={id} id={id} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("machineListMonitor.empty")}
        </p>
      )}
      {open && (
        <MachinePicker
          close={() => setOpen(false)}
          choose={(id) => {
            choose(id);
            setOpen(false);
          }}
        />
      )}
    </section>
  );
}
function SelectedMonitor({ id }: { id: string }) {
  const { t } = useTranslation(),
    query = useCircleQuery("/machines/" + id, machineSchema);
  return (
    <QueryView query={query}>
      {query.data && !query.isError && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <h3 className="break-words font-semibold">{query.data.name}</h3>
            <Button asChild variant="link">
              <Link to={"/machines/" + id}>
                {t("machineListMonitor.details")}
              </Link>
            </Button>
          </div>
          <MachineMonitoring key={id} machineId={id} />
        </>
      )}
    </QueryView>
  );
}
