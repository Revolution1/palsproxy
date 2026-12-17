import { FitPlan } from "./fit-plan";
import { ArrowUpRight } from "lucide-react";
import { siteDateTimeFormat } from "../../i18n";
import { DeleteRecipe } from "./delete";
import { HelpTip } from "../../components/help-tip";
import { RecipeDependencies } from "./dependencies";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { recipesResponseSchema } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { QueryView, Pager } from "../circle/common";
import { useCircleQuery } from "../circle/hooks";
import { recipeVersionHref } from "./links";

export function RecipeList({ kind, part }: { kind: string; part: string }) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const cursor =
    search.get("catalog") === "mine" ? (search.get("cursor") ?? "") : "";
  const query = useCircleQuery(
    "/recipes?kind=" + encodeURIComponent(kind),
    recipesResponseSchema,
    cursor,
  );
  const changeCursor = (value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      next.set("catalog", "mine");
      if (value) next.set("cursor", value);
      else next.delete("cursor");
      return next;
    });
  const number = new Intl.NumberFormat(i18n.language);
  const date = siteDateTimeFormat(i18n.language, { dateStyle: "medium" });
  return (
    <>
      <QueryView query={query}>
        {query.data && !query.isError && (
          <>
            {!query.data.items.length && (
              <p className="text-sm text-muted-foreground">
                {t(
                  cursor
                    ? "subscriptionHistory.emptyPage"
                    : "assetLibrary.filteredEmpty",
                )}
              </p>
            )}
            <ul className="divide-y divide-border">
              {query.data.items.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-start justify-between gap-4 py-4 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 flex-1 basis-60 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        className="break-words font-medium underline-offset-4 hover:underline"
                        to={recipeVersionHref(item.id, item.version, search)}
                      >
                        {item.name}
                      </Link>
                      <Badge variant="secondary">
                        {t("recipes." + item.kind)}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {part === "scripts" && (
                        <>Mihomo (Clash Meta) · SDK {item.sdk_version} · </>
                      )}
                      {t("recipes.version", {
                        version: number.format(item.version),
                      })}{" "}
                      · {date.format(new Date(item.created_at))}
                    </p>
                    <div className="flex items-center gap-2">
                      <RecipeDependencies
                        id={item.id}
                        count={item.subscription_count}
                      />
                      <HelpTip label={t("assetLibrary.usage")}>
                        {t("assetLibrary.usageHint")}
                      </HelpTip>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {item.kind === "template" && (
                      <FitPlan
                        part={part === "plans" ? undefined : part}
                        name={item.name}
                        fit={item.id + ":" + item.version}
                      />
                    )}
                    <Button asChild variant="outline" size="sm">
                      <Link
                        to={recipeVersionHref(item.id, item.version, search)}
                        aria-label={t("assetLibrary.viewNamed", {
                          name: item.name,
                        })}
                      >
                        {t("assetLibrary.view")}{" "}
                        <ArrowUpRight aria-hidden="true" />
                      </Link>
                    </Button>
                    <DeleteRecipe id={item.id} name={item.name} />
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
          next={query.data?.next_cursor}
          onChange={changeCursor}
        />
      )}
    </>
  );
}
