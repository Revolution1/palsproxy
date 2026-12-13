import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { sourceHistoryResponseSchema, type Source } from "@palsproxy/contracts";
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
import { formatDate, formatErrorCode } from "../../i18n";
export function SourceHistory({ source }: { source: Source }) {
  const { t } = useTranslation(),
    [params, setParams] = useSearchParams(),
    cursor = params.get("history_cursor") ?? "";
  const query = useCircleQuery(
    "/sources/" + source.id + "/history",
    sourceHistoryResponseSchema,
    cursor,
  );
  const signature = source.revision + ":" + source.remote?.sync?.state,
    last = useRef(signature);
  useEffect(() => {
    if (last.current !== signature) {
      last.current = signature;
      void query.refetch();
    }
  }, [signature, query.refetch]);
  return (
    <section className="grid gap-4">
      <div className="flex justify-between items-center">
        <h2>{t("sourceDetail.history")}</h2>
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t("sourceDetail.refreshHistory")}
        </Button>
      </div>
      <p className="hint">{t("sourceDetail.historyHint")}</p>
      <QueryView query={query}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("circle.time")}</TableHead>
              <TableHead>{t("circle.action")}</TableHead>
              <TableHead>{t("circle.status")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.data?.items.map((event) => (
              <TableRow key={event.id}>
                <TableCell>
                  {formatDate(Date.parse(event.created_at) / 1000)}
                </TableCell>
                <TableCell>
                  {t("circle.events." + event.action.replaceAll(".", "_"), {
                    defaultValue: event.action,
                  })}
                </TableCell>
                <TableCell>
                  {event.state ? (
                    <>
                      <Badge variant="outline">
                        {t("sourceSync." + event.state)}
                      </Badge>
                      {event.error_code && (
                        <p className="hint">{formatErrorCode(event.error_code)}</p>
                      )}
                    </>
                  ) : (
                    t("sourceDetail.saved")
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!query.data?.items.length && <p>{t("sourceDetail.noHistory")}</p>}
        <Pager
          cursor={cursor}
          next={query.data?.next_cursor}
          onChange={(value) =>
            setParams((p) => {
              const next = new URLSearchParams(p);
              if (value) next.set("history_cursor", value);
              else next.delete("history_cursor");
              return next;
            })
          }
        />
      </QueryView>
    </section>
  );
}
