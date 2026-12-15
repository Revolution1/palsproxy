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
import { siteDateTimeFormat, formatErrorCode } from "../../i18n";
export function SourceHistory({ source }: { source: Source }) {
  const { t, i18n } = useTranslation(),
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
  const day = siteDateTimeFormat(i18n.language, { dateStyle: "medium" });
  const time = siteDateTimeFormat(i18n.language, { timeStyle: "medium" });
  const groups = new Map<string, NonNullable<typeof query.data>["items"]>();
  for (const event of query.data?.items ?? []) {
    const key = day.format(new Date(event.created_at));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(event);
  }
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
          {[...groups].map(([date, events]) => (
            <TableBody key={date}>
              <TableRow className="bg-muted/50">
                <TableCell colSpan={3} className="font-medium">
                  {date}
                </TableCell>
              </TableRow>
              {events.map((event) => (
                <TableRow key={event.id}>
                  <TableCell>
                    {time.format(new Date(event.created_at))}
                  </TableCell>
                  <TableCell>
                    {event.kind === "sync"
                      ? t("libraryUX.sync")
                      : t(
                          "circle.events." + event.action.replaceAll(".", "_"),
                          {
                            defaultValue: event.action,
                          },
                        )}
                  </TableCell>
                  <TableCell>
                    {event.state ? (
                      <>
                        <Badge
                          variant={
                            event.state === "failed"
                              ? "warning"
                              : event.state === "succeeded"
                                ? "success"
                                : "outline"
                          }
                        >
                          {t("sourceSync." + event.state)}
                        </Badge>
                        {event.error_code && (
                          <p className="hint">
                            {formatErrorCode(event.error_code)}
                          </p>
                        )}
                      </>
                    ) : (
                      t("sourceDetail.saved")
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          ))}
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
