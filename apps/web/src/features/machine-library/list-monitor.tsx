import { useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { machineSchema } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { MachineMonitoring } from "./monitoring";
import { MachinePicker } from "./picker";
export function MachineListMonitor({ fallbackId }: { fallbackId?: string }) {
  const { t } = useTranslation(),
    [search, setSearch] = useSearchParams(),
    [open, setOpen] = useState(false);
  const id = search.get("monitor") || fallbackId;
  return (
    <section
      className="mt-6 min-w-0 space-y-4"
      aria-label={t("machineListMonitor.title")}
    >
      <div className="panel flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2>{t("machineListMonitor.title")}</h2>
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
            setSearch((previous) => {
              const next = new URLSearchParams(previous);
              next.set("monitor", id);
              return next;
            });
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
