import {PresetLibrary} from "./fit-plan";
import { Copy } from "lucide-react";
import { useState } from "react";
import { AssetCode } from "./asset-code";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  officialRouting,
  builtinRecipeSchema,
  builtinRecipesSchema,
} from "@palsproxy/contracts";
import { recipeListHref } from "./links";
import { ResourcePage } from "../../components/resource-page";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { RecipeParameterSummary } from "./parameter-summary";
import { CopyRecipe } from "./shared-copy";
export function BuiltinRecipes() {
  const { t, i18n } = useTranslation(),
    [search] = useSearchParams();
  const locale = i18n.language.startsWith("zh") ? "zh-CN" : "en";
  const kind = search.get("kind");
  const query = useCircleQuery(
    "/builtin-recipes" + (kind ? "?kind=" + encodeURIComponent(kind) : ""),
    builtinRecipesSchema,
  );
  return (
    <>
      {kind!=="script" && <PresetLibrary/>}
      <h3>{t("reuse.examples")}</h3>
      <QueryView query={query}>
        {query.data && !query.isError && (
          <ul className="divide-y divide-border">
            {query.data.items.map((item) => (
              <li
                key={item.slug + ":" + item.version}
                className="flex min-w-0 flex-col gap-2 py-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    className="break-words font-medium underline-offset-4 hover:underline"
                    to={{
                      pathname: `/recipes/builtin/${item.slug}/versions/${item.version}`,
                      search: search.toString(),
                    }}
                  >
                    {item.name[locale]}
                  </Link>
                  <Badge variant="secondary">
                    {t("assetLibrary.typeNames." + item.kind)}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  {item.description[locale]}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("assetBuiltins.author")} ·{" "}
                  {t("recipes.version", { version: item.version })} · Mihomo ·
                  SDK {item.sdk_version}
                </p>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </>
  );
}
export function BuiltinRecipeDetail() {
  const { slug = "", version = "" } = useParams(),
    { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith("zh") ? "zh-CN" : "en";
  const query = useCircleQuery(
    `/builtin-recipes/${encodeURIComponent(slug)}/versions/${encodeURIComponent(version)}`,
    builtinRecipeSchema,
  );
  const data = query.isError ? undefined : query.data;
  const [search] = useSearchParams();
  const [copying, setCopying] = useState(false);
  return (
    <ResourcePage
      backTo={recipeListHref(search, "builtin")}
      title={data?.name[locale] ?? t("shell.recipeDetail")}
      description={data?.description[locale] ?? t("assetBuiltins.hint")}
      action={
        data && (
          <Button onClick={() => setCopying(true)}>
            <Copy aria-hidden="true" /> {t("assetSharing.copy")}
          </Button>
        )
      }
    >
      <QueryView query={query}>
        {data && (
          <>
            <p className="text-sm text-muted-foreground">
              {t("assetBuiltins.author")} ·{" "}
              {t("recipes.version", { version: data.version })} · Mihomo · SDK{" "}
              {data.bundle.sdk_version}
            </p>
            {data.slug === officialRouting.slug && (
              <p className="text-sm text-muted-foreground">{t("assetBuiltins.plannerHint")}</p>
            )}
            <section className="panel space-y-4">
              <RecipeParameterSummary
                definitions={data.bundle.payload.parameterDefinitions}
              />
            </section>
            <AssetCode payload={data.bundle.payload} />
            {copying && (
              <CopyRecipe
                data={{ name: data.name[locale], version: data.version }}
                path={`/builtin-recipes/${data.slug}/copies`}
                hint={t("assetBuiltins.copyHint")}
                close={() => setCopying(false)}
                refresh={query.refetch}
              />
            )}
          </>
        )}
      </QueryView>
    </ResourcePage>
  );
}
