import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "../../components/ui/dialog";
import { Targets } from "./apply-targets";
import { presets } from "../subscription-library/plan-reuse";
import { MapPin, Route, Network, ListOrdered } from "lucide-react";

export function FitPlan({
  fit,
  name,
  part,
}: {
  fit: string;
  name: string;
  part?: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const action = t(
    fit === "other"
      ? "copyFlow.fromOther"
      : part === "rules" && fit.includes(":")
        ? "copyFlow.extractRule"
        : part
          ? "copyFlow.choose" + part
          : "reuse.fit",
  );
  const start = (id: string) =>
    navigate(
      "/subscriptions/" +
        id +
        "?" +
        new URLSearchParams(part ? { take: part, item: fit } : { fit }),
    );
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
        aria-label={action + " · " + name}
      >
        {action}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[88dvh] overflow-auto">
          <DialogTitle className="break-words">{name}</DialogTitle>
          <DialogDescription>
            {t(part ? "copyFlow.target" : "reuse.fitHint")}
          </DialogDescription>
          <Button type="button" onClick={() => start("new")}>
            {t("subscriptions.create")}
          </Button>
          <Targets embedded select={start} />
        </DialogContent>
      </Dialog>
    </>
  );
}

export function PresetLibrary() {
  const { t } = useTranslation();
  const icons = {
    smart: Route,
    simple: Network,
    region: MapPin,
    backup: ListOrdered,
  };
  return (
    <section className="grid min-w-0 gap-3 md:grid-cols-2">
      {presets.map((key) => {
        const Icon = icons[key];
        const name = t("reuse." + key);
        return (
          <div
            key={key}
            className="flex min-w-0 items-start gap-3 rounded-lg border p-4"
          >
            <Icon
              className="mt-1 size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm">
                  {name}{" "}
                  {key === "smart" && (
                    <Badge variant="secondary">
                      {t("clashFile.recommended")}
                    </Badge>
                  )}
                </strong>
                <FitPlan fit={key} name={name} />
              </div>
              <p className="text-sm text-muted-foreground">
                {t("reuse." + key + "Info")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t(
                  key === "backup"
                    ? "clashFile.backupClients"
                    : "clashFile.clients",
                )}
              </p>
            </div>
          </div>
        );
      })}
    </section>
  );
}
