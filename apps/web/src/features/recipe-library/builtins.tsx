import { Copy } from "lucide-react";
import { useState } from "react";
import { AssetCode } from "./asset-code";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  builtinRecipeSchema,
  builtinRecipesSchema,
} from "@palsproxy/contracts";
import { Heading } from "../../components/ui/common";
import { ResourcePage } from "../../components/resource-page";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { RecipeScopeTabs, RecipeTypeTabs } from "./scope-tabs";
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
      <Heading
        title={t("recipes.title")}
        description={t("assetBuiltins.hint")}
      />
      <div className="space-y-5">
        <RecipeScopeTabs />
        <RecipeTypeTabs />
        <section className="panel space-y-4">
          <h2>{t("assetBuiltins.catalog")}</h2>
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
                        to={`/recipes/builtin/${item.slug}/versions/${item.version}`}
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
                      {t("recipes.version", { version: item.version })} · Mihomo
                      · SDK {item.sdk_version}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </QueryView>
        </section>
      </div>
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
  const [copying, setCopying] = useState(false);
  return (
    <ResourcePage
      backTo="/recipes?catalog=builtin"
      title={data?.name[locale] ?? t("assetBuiltins.catalog")}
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
            <p className="text-sm text-muted-foreground">
              {t("assetBuiltins.hint")}
            </p>
            <section className="panel space-y-4">
              <RecipeParameterSummary
                definitions={data.bundle.payload.parameterDefinitions}
              />
            </section>
            <AssetCode
              source={data.bundle.payload.source}
              kind={data.bundle.payload.kind}
            />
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
