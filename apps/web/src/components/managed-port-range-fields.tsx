import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

type Ports = {
  port: number;
  server_port: number;
  listen_port_end?: number;
  server_port_end?: number;
};
export function ManagedPortRangeFields({
  value,
  onChange,
  disabled,
  memberPorts = false,
  members = 1,
}: {
  value: Ports;
  onChange: (value: Pick<Ports, "listen_port_end" | "server_port_end">) => void;
  disabled?: boolean;
  memberPorts?: boolean;
  members?: number;
}) {
  const id = useId(),
    { t } = useTranslation();
  const capacity = (value.listen_port_end ?? value.port) - value.port + 1;
  return (
    <div className="grid gap-2">
      <div className="grid gap-4 sm:grid-cols-2">
        {(["listen_port_end", "server_port_end"] as const).map((key) => (
          <div key={key} className="space-y-2">
            <Label htmlFor={id + key}>{t(`mieru.${key}`)}</Label>
            <Input
              id={id + key}
              type="number"
              min={1}
              max={65535}
              disabled={disabled}
              value={value[key] ?? ""}
              onChange={(e) =>
                onChange({
                  listen_port_end: value.listen_port_end,
                  server_port_end: value.server_port_end,
                  [key]:
                    e.target.value === "" ? undefined : Number(e.target.value),
                })
              }
            />
          </div>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        {t(memberPorts ? "chachaPorts.rangeHint" : "mieru.managedRangeHint")}
      </p>
      {memberPorts && capacity >= 1 && capacity <= 64 && (
        <p className="text-sm">
          {t("chachaPorts.draftCapacity", { count: capacity })}
        </p>
      )}
      {memberPorts && members > capacity && (
        <p role="status" className="rounded-lg border bg-muted/40 p-3 text-sm">
          {t("chachaPorts.draftWaiting", {
            count: Math.max(0, members - capacity),
          })}
        </p>
      )}
    </div>
  );
}
