import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { recipeSharesSchema } from "@palsproxy/contracts";
import { Heading } from "../../components/ui/common";
import { Badge } from "../../components/ui/badge";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
import { RecipeScopeTabs, RecipeTypeTabs } from "./scope-tabs";
export function SharedRecipes() {
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const cursor = search.get("cursor") ?? "",
    kind = search.get("kind");
  const query = useCircleQuery(
    "/recipe-shares" + (kind ? "?kind=" + encodeURIComponent(kind) : ""),
    recipeSharesSchema,
    cursor,
  );
  return (
    <>
      <Heading
        title={t("recipes.title")}
        description={t("assetSharing.catalogHint")}
      />
      <div className="space-y-5">
        <RecipeScopeTabs />
        <RecipeTypeTabs />
        <section className="panel space-y-4">
          <h2>{t("assetSharing.catalog")}</h2>
          <QueryView query={query}>
            {query.data && !query.isError && (
              <ul className="divide-y divide-border">
                {!query.data.items.length && (
                  <li className="py-6 text-sm text-muted-foreground">
                    {t("assetSharing.empty")}
                  </li>
                )}
                {query.data.items.map((item) => (
                  <li key={item.id} className="space-y-2 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        className="break-words font-medium underline-offset-4 hover:underline"
                        to={`/recipes/shared/${item.id}`}
                      >
                        {item.name}
                      </Link>
                      <Badge variant="secondary">
                        {t("assetLibrary.typeNames." + item.kind)}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {t("assetSharing.author", {
                        name: item.author.display_name,
                      })}{" "}
                      · {t("recipes.version", { version: item.version })} ·
                      Mihomo (Clash Meta) · SDK 1
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </QueryView>
          {(cursor || query.data?.next_cursor) && (
            <Pager
              cursor={cursor}
              next={query.isError ? null : query.data?.next_cursor}
              onChange={(value) =>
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
      </div>
    </>
  );
}
