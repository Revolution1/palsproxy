import { useTranslation } from "react-i18next";
import { databaseBudgetSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "./hooks";
import { QueryView } from "./common";
import { Button } from "../../components/ui/button";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { formatNumber, formatDate } from "../../i18n";
export function DatabaseBudgetStatus() {
  const { t } = useTranslation(),
    query = useCircleQuery("/admin/database-budget", databaseBudgetSchema);
  return (
    <section className="panel space-y-4" aria-label={t("databaseBudget.title")}>
      <div className="flex flex-wrap justify-between gap-2">
        <h2>{t("databaseBudget.title")}</h2>
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t("machines.refresh")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t(query.data?.provider === "postgres" ? "databaseBudget.postgresDescription" : "databaseBudget.description")}
      </p>
      <QueryView query={query}>
        {query.data && (
          <>
            <p className="text-sm">
              {t("databaseBudget.mode." + query.data.mode)}
            </p>
            {query.data.mode === "enforce" && (
              <>
                <p className="text-sm text-muted-foreground">
                  {t("databaseBudget.reset", {
                    time: formatDate(Date.parse(query.data.reset_at) / 1000),
                    quota: formatNumber(query.data.daily_write_rows),
                    margin: formatNumber(query.data.headroom_percent),
                  })}
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  {query.data.pools.map((pool) => (
                    <div
                      key={pool.pool}
                      className="rounded-lg border p-3 space-y-2"
                    >
                      <h3 className="text-sm font-medium">
                        {t("databaseBudget.pools." + pool.pool)}
                      </h3>
                      <p className="text-sm tabular-nums">
                        {t("databaseBudget.usage", {
                          spent: formatNumber(pool.spent),
                          held: formatNumber(pool.held),
                          limit: formatNumber(pool.limit),
                        })}
                      </p>
                      {pool.tripped && (
                        <Alert variant="destructive">
                          <AlertDescription>
                            {t("databaseBudget.tripped")}
                          </AlertDescription>
                        </Alert>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </QueryView>
    </section>
  );
}
