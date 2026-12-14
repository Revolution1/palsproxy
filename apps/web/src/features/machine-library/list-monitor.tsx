import { useEffect, useRef, useState } from "react";
import { useSearchParams, useLocation, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { machineSchema, type Machine } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { heartbeatInterval } from "./heartbeat";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { MachineMonitoring } from "./monitoring";
import { MachinePicker } from "./picker";
export const monitorAnchor = "server-monitor";
export function MachineListMonitor({
  machines,
  loading,
  choose,
}: {
  machines?: Machine[];
  loading: boolean;
  choose: (id: string) => void;
}) {
  const { t } = useTranslation(),
    [search] = useSearchParams(),
    location = useLocation(),
    [open, setOpen] = useState(false);
  const id = search.get("monitor") || machines?.[0]?.id;
  const listed = machines?.find((machine) => machine.id === id);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (location.hash !== "#" + monitorAnchor || !heading.current) return;
    const target = heading.current;
    const trigger = document.activeElement;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
    return () => {
      if (
        trigger instanceof HTMLButtonElement &&
        trigger.isConnected &&
        target === document.activeElement
      )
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
          <h2
            ref={heading}
            id={monitorAnchor}
            tabIndex={-1}
            className="scroll-mt-24"
          >
            {t("machineListMonitor.title")}
          </h2>
          <Button variant="outline" onClick={() => setOpen(true)}>
            {t("machineListMonitor.choose")}
          </Button>
        </div>
        <p className="m-0! text-sm text-muted-foreground">
          {t("machineListMonitor.hint")}
        </p>
      </div>
      {loading ? null : listed ? (
        <Monitor key={listed.id} machine={listed} />
      ) : id ? (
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
  const query = useCircleQuery("/machines/" + id, machineSchema, "", () => heartbeatInterval, {refetchOnWindowFocus:"always"});
  return (
    <QueryView query={query}>
      {query.data && !query.isError && <Monitor machine={query.data} />}
    </QueryView>
  );
}

function Monitor({ machine }: { machine: Machine }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <h3 className="break-words font-semibold">{machine.name}</h3>
        <Button asChild variant="link">
          <Link to={"/machines/" + machine.id}>
            {t("machineListMonitor.details")}
          </Link>
        </Button>
      </div>
      <MachineMonitoring machineId={machine.id} />
    </>
  );
}
