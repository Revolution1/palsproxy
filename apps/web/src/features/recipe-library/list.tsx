import { FitPlan } from "./fit-plan";
import { ArrowRight, ArrowUpRight, FolderOpen } from "lucide-react";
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

export function RecipeList() {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const kind = search.get("kind") ?? "all",
    cursor = search.get("cursor") ?? "";
  const query = useCircleQuery(
    "/recipes" + (kind === "all" ? "" : "?kind=" + encodeURIComponent(kind)),
    recipesResponseSchema,
    cursor,
  );
  const changeCursor = (value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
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
            {!query.data.items.length &&
              (cursor || kind !== "all" ? (
                <div className="flex flex-wrap items-center gap-3 py-4">
                  <p className="text-sm text-muted-foreground">
                    {t(
                      cursor
                        ? "subscriptionHistory.emptyPage"
                        : "assetLibrary.filteredEmpty",
                    )}
                  </p>
                  {!cursor && (
                    <Button variant="outline" onClick={() => setSearch({})}>
                      {t("circle.clearFilters")}
                    </Button>
                  )}
                </div>
              ) : (
                <div
                  className="flex items-start gap-5 px-4 py-8 max-sm:flex-col max-sm:gap-3 max-sm:px-0 max-sm:py-5"
                  data-empty-catalog=""
                >
                  <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-muted">
                    <FolderOpen className="size-7" aria-hidden="true" />
                  </span>
                  <div className="grid min-w-0 gap-2">
                    <h2>{t("assetLibrary.emptyTitle")}</h2>
                    <div className="text-sm leading-6 text-muted-foreground">
                      <p>{t("assetLibrary.builtinHint")}</p>
                      <p>{t("recipes.empty")}</p>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button asChild>
                        <Link to="?catalog=builtin">
                          {t("assetLibrary.browseBuiltins")}
                          <ArrowRight aria-hidden="true" />
                        </Link>
                      </Button>
                      <Button asChild variant="outline">
                        <Link to="?catalog=shared">
                          {t("assetLibrary.browseShared")}
                        </Link>
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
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
                      Mihomo (Clash Meta) · SDK {item.sdk_version} ·{" "}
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
