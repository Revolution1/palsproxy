import { Server } from "lucide-react";
import { useContext, useState, useRef } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { adminOverviewSchema, z } from "@palsproxy/contracts";
import { ActorContext } from "./hooks";
import { MemberDetails } from "./member-details";
import { Button } from "../../components/ui/button";
import { formatNumber } from "../../i18n";
type Summary = NonNullable<
  z.infer<typeof adminOverviewSchema>["machine_attention"]
>;
export function AdminMachineAttention({ summary }: { summary: Summary }) {
  const { t } = useTranslation(),
    actor = useContext(ActorContext);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [member, setMember] = useState<{
    id: string;
    display_name: string;
  } | null>(null);
  return (
    <section
      className="panel space-y-4"
      aria-label={t("adminMachineAttention.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2">
          <Server className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          {t("adminMachineAttention.title")}
        </h2>
        <span className={summary.count > 0 ? "text-sm font-semibold tabular-nums text-warning" : "text-sm tabular-nums"}>
          {formatNumber(summary.count)}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("adminMachineAttention.hint")}
      </p>
      {summary.items.length ? (
        <ul className="m-0! list-none divide-y p-0!">
          {summary.items.map((machine) => (
            <li
              key={machine.id}
              className="flex flex-wrap items-center justify-between gap-3 py-4"
            >
              <div className="min-w-0">
                <strong className="break-words">{machine.name}</strong>
                <p className="text-sm text-muted-foreground">
                  {machine.owner_name} ·{" "}
                  {t("machineSetup.states." + machine.state)}
                </p>
              </div>
              {machine.owner_id === actor ? (
                <Button variant="outline" asChild>
                  <Link to={"/machines/" + machine.id}>
                    {t("adminMachineAttention.inspect")}
                  </Link>
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onClick={(event) => {
                    trigger.current = event.currentTarget;
                    setMember({
                      id: machine.owner_id,
                      display_name: machine.owner_name,
                    });
                  }}
                >
                  {t("adminMachineAttention.owner")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("adminMachineAttention.empty")}</p>
      )}
      {member && (
        <MemberDetails
          member={member}
          close={() => setMember(null)}
          restoreFocus={() => trigger.current?.focus()}
        />
      )}
    </section>
  );
}
