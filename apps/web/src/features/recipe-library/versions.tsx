import {siteDateTimeFormat} from "../../i18n";
import { DeleteRecipeVersion } from "./delete";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { recipeVersionsSchema } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { QueryView, Pager } from "../circle/common";
import { useCircleQuery } from "../circle/hooks";
import { recipeVersionHref } from "./links";
import { RecipeDependencies } from "./dependencies";

export function RecipeVersions({
  id,
  current,
}: {
  id: string;
  current: number;
}) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const cursor = search.get("versionCursor") ?? "";
  const query = useCircleQuery(
    `/recipes/${id}/versions`,
    recipeVersionsSchema,
    cursor,
  );
  const change = (value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set("versionCursor", value);
      else next.delete("versionCursor");
      return next;
    });
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <section className="space-y-4" aria-label={t("assetVersions.list")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3>{t("assetVersions.list")}</h3>
        <Button
          type="button"
          variant="outline"
          disabled={query.isFetching}
          onClick={() => (cursor ? change("") : void query.refetch())}
        >
          {t("subscriptionHistory.refresh")}
        </Button>
      </div>
      <QueryView query={query}>
        {query.data && !query.isError && (
          <>
            {!query.data.items.length && (
              <p className="text-sm text-muted-foreground">
                {t("subscriptionHistory.emptyPage")}
              </p>
            )}
            <ul className="divide-y divide-border">
              {query.data.items.map((item) => (
                <li
                  key={item.version}
                  className="flex flex-wrap items-start justify-between gap-3 py-4 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        className="font-medium underline-offset-4 hover:underline"
                        to={recipeVersionHref(id, item.version, search)}
                      >
                        {t("recipes.version", { version: item.version })}
                      </Link>
                      {item.version === query.data!.latest_version && (
                        <Badge variant="secondary">
                          {t("assetVersions.latest")}
                        </Badge>
                      )}
                      {item.version === current && (
                        <Badge variant="outline">
                          {t("assetVersions.viewing")}
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      <time dateTime={item.created_at}>
                        {date.format(new Date(item.created_at))}
                      </time>{" "}
                      · SDK {item.sdk_version}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <RecipeDependencies
                      id={id}
                      version={item.version}
                      count={item.subscription_count}
                    />
                    <DeleteRecipeVersion id={id} version={item.version} />
                  </div>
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
          onChange={change}
        />
      )}
    </section>
  );
}
