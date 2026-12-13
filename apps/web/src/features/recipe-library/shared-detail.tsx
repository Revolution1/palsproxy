import { Copy } from "lucide-react";
import { useState } from "react";
import { AssetCode } from "./asset-code";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { recipeShareContentSchema, type z } from "@palsproxy/contracts";
import { ResourcePage } from "../../components/resource-page";
import { Button } from "../../components/ui/button";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { RecipeParameterSummary } from "./parameter-summary";
import { CopyShared } from "./shared-copy";
export function SharedRecipeDetail() {
  const { id = "" } = useParams(),
    { t } = useTranslation();
  const query = useCircleQuery(
    "/recipe-shares/" + encodeURIComponent(id),
    recipeShareContentSchema,
  );
  const [copying, setCopying] = useState<z.infer<
    typeof recipeShareContentSchema
  > | null>(null);
  const data = query.isError ? undefined : query.data;
  return (
    <ResourcePage
      backTo="/recipes?catalog=shared"
      title={data?.name ?? t("assetSharing.catalog")}
      description={t("assetSharing.copyHint")}
      action={
        data && (
          <Button onClick={() => setCopying(data)}>
            <Copy aria-hidden="true" /> {t("assetSharing.copy")}
          </Button>
        )
      }
    >
      <QueryView query={query}>
        {data && (
          <>
            <p className="text-sm text-muted-foreground">
              {t("assetSharing.author", { name: data.author.display_name })} ·{" "}
              {t("recipes.version", { version: data.version })}
            </p>
            <section className="panel min-w-0 space-y-4">
              <h2>{t("assetLibrary.tabs.overview")}</h2>
              <RecipeParameterSummary
                definitions={data.bundle.payload.parameterDefinitions}
              />
            </section>
            <AssetCode
              source={data.bundle.payload.source}
              kind={data.bundle.payload.kind}
            />
            {copying && (
              <CopyShared
                data={copying}
                close={() => setCopying(null)}
                refresh={() => query.refetch()}
              />
            )}
          </>
        )}
      </QueryView>
    </ResourcePage>
  );
}
