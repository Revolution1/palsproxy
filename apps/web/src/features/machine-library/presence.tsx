import { siteDateTimeFormat } from "../../i18n";
import { useState } from "react";
import { useObservationClock } from "./observation-clock";
import { useTranslation } from "react-i18next";
import { machinePresenceSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
import { Button } from "../../components/ui/button";
import { StatusBadge } from "../../components/status-badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../../components/ui/table";
import { HelpTip } from "../../components/help-tip";

export function MachinePresence({
  machineId,
  nodeId,
}: {
  machineId: string;
  nodeId?: string;
}) {
  const { t, i18n } = useTranslation(),
    [cursor, setCursor] = useState("");
  const query = useCircleQuery(
    "/machines/" +
      machineId +
      "/presence" +
      (nodeId ? "?node_id=" + encodeURIComponent(nodeId) : ""),
    machinePresenceSchema,
    cursor,
  );
  const { refetch } = query;
  const now = useObservationClock(refetch);
  const data = query.isError ? undefined : query.data,
    state =
      data?.state === "current" &&
      (!data.valid_until ||
        Date.parse(data.valid_until) <= Math.max(now, Date.now()))
        ? "stale"
        : data?.state;
  const date = siteDateTimeFormat(i18n.language, {
      dateStyle: "medium",
      timeStyle: "medium",
    }),
    number = new Intl.NumberFormat(i18n.language);
  return (
    <section className="min-w-0 max-w-full space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3>
          {t("machinePresence.title")}
          <HelpTip label={t("machinePresence.title")}>
            {t("machinePresence.hint")}
          </HelpTip>
        </h3>
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => {
            if (cursor) setCursor("");
            else void refetch();
          }}
        >
          {t("machines.refresh")}
        </Button>
      </div>

      <QueryView query={query}>
        {state && (
          <StatusBadge
            tone={
              state === "current"
                ? "success"
                : state === "stale"
                  ? "warning"
                  : "secondary"
            }
          >
            {t("machinePresence." + state)}
          </StatusBadge>
        )}
        {data?.sampled_at && (
          <p className="text-sm text-muted-foreground">
            {t("machinePresence.sampled")}:{" "}
            {date.format(new Date(data.sampled_at))}
          </p>
        )}
        {state === "current" &&
          (data?.items.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  {["node", "member", "ips"].map((key) => (
                    <TableHead key={key}>
                      {t("machinePresence." + key)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((row) => (
                  <TableRow key={row.node_id + "/" + row.member_id}>
                    <TableCell>{row.node_name}</TableCell>
                    <TableCell>{row.display_name}</TableCell>
                    <TableCell className="tabular-nums">
                      {number.format(row.active_ips)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("machinePresence.empty")}
            </p>
          ))}
        <Pager
          cursor={cursor}
          next={state === "current" ? data?.next_cursor : null}
          onChange={setCursor}
        />
      </QueryView>
    </section>
  );
}
