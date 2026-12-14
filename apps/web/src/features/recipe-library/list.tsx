import { ArrowUpRight, Upload } from "lucide-react";
import {siteDateTimeFormat} from "../../i18n";
import { RecipeScopeTabs, RecipeTypeTabs } from "./scope-tabs";
import { DeleteRecipe } from "./delete";
import { RecipeDependencies } from "./dependencies";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { recipesResponseSchema } from "@palsproxy/contracts";
import { Heading } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { HelpTip } from "../../components/help-tip";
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
  const change = (key: string, value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key === "kind") next.delete("cursor");
      return next;
    });
  const number = new Intl.NumberFormat(i18n.language);
  const date = siteDateTimeFormat(i18n.language, { dateStyle: "medium" });
  return (
    <>
      <Heading
        title={t("recipes.title")}
        description={t("recipes.hint")}
        help={t("recipes.hint")}
        action={
          <Button asChild variant="outline">
            <Link to="/automation"><Upload aria-hidden="true" /> {t("recipes.uploadTitle")}</Link>
          </Button>
        }
      />
      <div className="space-y-5">
        <RecipeScopeTabs/>
        <RecipeTypeTabs/>

        <section
          className="panel space-y-5"
          aria-label={t("assetLibrary.mine")}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2>{t("assetLibrary.mine")}</h2>
            <HelpTip label={t("assetLibrary.usage")}>
              {t("assetLibrary.usageHint")}
            </HelpTip>
          </div>
          <QueryView query={query}>
            {query.data && !query.isError && (
              <>
                {!query.data.items.length && (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    {t(
                      cursor
                        ? "subscriptionHistory.emptyPage"
                        : "recipes.empty",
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
                            to={recipeVersionHref(
                              item.id,
                              item.version,
                              search,
                            )}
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
                        <RecipeDependencies
                          id={item.id}
                          count={item.subscription_count}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <Button asChild variant="outline" size="sm">
                          <Link
                            to={recipeVersionHref(item.id, item.version, search)}
                            aria-label={t("assetLibrary.viewNamed", {
                              name: item.name,
                            })}
                          >
                            {t("assetLibrary.view")} <ArrowUpRight aria-hidden="true" />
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
              onChange={(value) => change("cursor", value)}
            />
          )}
        </section>
        <div>
          <p className="text-sm text-muted-foreground">
            {t("assetLibrary.builtinHint")}
          </p>
        </div>
      </div>
    </>
  );
}
