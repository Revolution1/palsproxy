import { formatBytes } from "../../lib/format-bytes";
import { siteDateTimeFormat } from "../../i18n";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { machineUsageSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../../components/ui/table";
import { HelpTip } from "../../components/help-tip";

export function MachineUsage({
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
      "/usage" +
      (nodeId ? "?node_id=" + encodeURIComponent(nodeId) : ""),
    machineUsageSchema,
    cursor,
  );
  const number = new Intl.NumberFormat(i18n.language),
    date = siteDateTimeFormat(i18n.language, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  return (
    <section
      className={
        "min-w-0 max-w-full space-y-3" + (nodeId ? " mt-6 border-t pt-4" : "")
      }
    >
      <div className="flex items-center justify-between gap-2">
        <h3>
          {t("machineUsage.title")}
          <HelpTip label={t("machineUsage.title")}>
            {t("machineUsage.hint")}
          </HelpTip>
        </h3>
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t("machines.refresh")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t(nodeId ? "machineUsage.hint" : "monitorView.cumulative")}
      </p>
      <QueryView query={query}>
        {!query.isError && query.data?.items.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                {["node", "member", "upload", "download", "sampled"].map(
                  (key) => (
                    <TableHead key={key}>{t("machineUsage." + key)}</TableHead>
                  ),
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.items.map((row) => (
                <TableRow key={row.node_id + "/" + row.member_id}>
                  <TableCell>
                    {row.node_name}
                    {row.archived && (
                      <Badge variant="outline">{t("sources.archived")}</Badge>
                    )}
                  </TableCell>
                  <TableCell>{row.display_name}</TableCell>
                  <TableCell
                    className="whitespace-nowrap tabular-nums"
                    title={number.format(BigInt(row.upload_bytes)) + " B"}
                  >
                    {formatBytes(row.upload_bytes, i18n.language)}
                  </TableCell>
                  <TableCell
                    className="whitespace-nowrap tabular-nums"
                    title={number.format(BigInt(row.download_bytes)) + " B"}
                  >
                    {formatBytes(row.download_bytes, i18n.language)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {date.format(new Date(row.last_sampled_at))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("machineUsage.empty")}
          </p>
        )}
        <Pager
          cursor={cursor}
          next={query.isError ? null : query.data?.next_cursor}
          onChange={setCursor}
        />
      </QueryView>
    </section>
  );
}
