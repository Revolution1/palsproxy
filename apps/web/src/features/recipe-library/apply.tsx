import { useState } from "react";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  recipeVersionContentSchema,
  subscriptionSchema,
  type z,
} from "@palsproxy/contracts";
import { RecipeDescription } from "./recipe-reference";
import { ResourcePage } from "../../components/resource-page";
import { QueryView, queryAccessDenied } from "../circle/common";
import { useCircleQuery } from "../circle/hooks";
import { recipeVersionHref } from "./links";
import { Targets } from "./apply-targets";
import { Application } from "./apply-editor";
type Asset = z.infer<typeof recipeVersionContentSchema>;

export function RecipeApply() {
  const { id = "", version = "" } = useParams(),
    { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const asset = useCircleQuery(
    `/recipes/${encodeURIComponent(id)}/versions/${encodeURIComponent(version)}`,
    recipeVersionContentSchema,
  );
  const subscription = search.get("subscription");
  return (
    <ResourcePage
      title={t("assetApply.open")}
      parentTitle={
        !queryAccessDenied(asset) && asset.data
          ? asset.data.name
          : t("shell.recipeDetail")
      }
      description={t("assetApply.hint")}
      backTo={recipeVersionHref(id, version)}
    >
      <QueryView query={asset}>
        {asset.data && !queryAccessDenied(asset) && (
          <>
            <p className="text-sm font-medium">
              {asset.data.name} ·{" "}
              {t("recipes.version", { version: asset.data.version })} ·{" "}
              {t("assetLibrary.typeNames." + asset.data.kind)}
            </p>
            <RecipeDescription text={asset.data.bundle.payload.description} />
            {subscription ? (
              <Target
                key={subscription + ":" + id + ":" + version}
                id={subscription}
                asset={asset.data}
              />
            ) : (
              <Targets
                select={(value) =>
                  setSearch((previous) => {
                    const next = new URLSearchParams(previous);
                    next.set("subscription", value);
                    return next;
                  })
                }
              />
            )}
          </>
        )}
      </QueryView>
    </ResourcePage>
  );
}
function Target({ id, asset }: { id: string; asset: Asset }) {
  const [epoch, setEpoch] = useState(0);
  const query = useCircleQuery(
    "/subscriptions/" + encodeURIComponent(id),
    subscriptionSchema,
  );
  return (
    <QueryView query={query}>
      {query.data &&
        !queryAccessDenied(query) &&
        (asset.kind === "template" &&
        query.data.routing?.custom &&
        query.data.template?.recipe_id === asset.id &&
        query.data.template.version !== asset.version ? (
          <Navigate
            replace
            to={
              "/subscriptions/" +
              query.data.id +
              "?fit=" +
              asset.id +
              ":" +
              asset.version
            }
          />
        ) : (
          <Application
            key={epoch}
            reload={async () => {
              const result = await query.refetch();
              if (!result.isError) setEpoch((value) => value + 1);
            }}
            saved={query.data}
            asset={asset}
            refreshing={query.isFetching}
            refresh={() => query.refetch()}
          />
        ))}
    </QueryView>
  );
}
