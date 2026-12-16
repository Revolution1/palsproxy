import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { subscriptionsResponseSchema } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { QueryView, Pager } from "../circle/common";
import { useCircleQuery } from "../circle/hooks";
import { ProcessingSummary } from "../subscription-library/processing-summary";

export function Targets({
  select,
  embedded,
}: {
  embedded?: boolean;
  select: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const [page, setPage] = useState("");
  const cursor = embedded ? page : (search.get("cursor") ?? "");
  const query = useCircleQuery(
    "/subscriptions",
    subscriptionsResponseSchema,
    cursor,
  );
  return (
    <section className="panel space-y-4">
      <h2>{t("assetApply.choose")}</h2>
      <QueryView query={query}>
        {query.data && !query.isError && (
          <>
            {!embedded && !query.data.items.length && (
              <p>
                {t("assetApply.empty")}{" "}
                <Link className="underline" to="/subscriptions/new">
                  {t("subscriptions.create")}
                </Link>
              </p>
            )}
            <ul className="divide-y divide-border">
              {query.data.items.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="break-words font-medium">
                      {item.name}{" "}
                      <Badge variant="secondary">
                        {t(
                          "assetVersions." +
                            (item.status === "paused" ? "paused" : "active"),
                        )}
                      </Badge>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      <ProcessingSummary value={item} />
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    aria-label={t("assetApply.select", { name: item.name })}
                    onClick={() => select(item.id)}
                  >
                    {t("assetApply.selectAction")}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </QueryView>
      {(cursor || query.data?.next_cursor) && (
        <Pager
          cursor={cursor}
          next={query.isError ? null : query.data?.next_cursor}
          onChange={
            embedded
              ? setPage
              : (value) =>
                  setSearch((previous) => {
                    const next = new URLSearchParams(previous);
                    if (value) next.set("cursor", value);
                    else next.delete("cursor");
                    return next;
                  })
          }
        />
      )}
    </section>
  );
}
