import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../../components/ui/tooltip";
import { parseTemplateSource } from "@palsproxy/subscriptions/template-source";
import { templateAliases } from "../recipe-library/template-aliases";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { recipeVersionHref } from "../recipe-library/links";
import { ParameterFields } from "../recipe-library/parameter-fields";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  recipeVersionContentSchema,
  type SubscriptionInput,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";
import {
  RecipeDescription,
  RecipeReference,
} from "../recipe-library/recipe-reference";
import { AssetCode } from "../recipe-library/asset-code";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";

export function RecipeBinding({
  value,
  onChange,
  disabled,
  inlineMapping,
}: {
  inlineMapping?: boolean;
  value: NonNullable<SubscriptionInput["template"]>;
  onChange: (value: NonNullable<SubscriptionInput["template"]>) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const query = useCircleQuery(
    "/recipes/" + value.recipe_id + "/versions/" + value.version,
    recipeVersionContentSchema,
  );
  const data = query.isError ? undefined : query.data;
  const aliases =
    !inlineMapping && data?.bundle.payload.kind === "template"
      ? templateAliases(parseTemplateSource(data.bundle.payload))
      : [];
  return (
    <QueryView query={query}>
      {data && (
        <div className="min-w-0 space-y-3">
          <p className="text-sm break-words">
            {data.name} · {t("recipes.version", { version: data.version })} ·{" "}
            {t("recipes." + data.kind)}
          </p>
          {data.latest_version && data.latest_version > value.version && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() =>
                onChange({ ...value, version: data.latest_version! })
              }
            >
              {t(
                data.kind === "script" ? "upgrade.script" : "upgrade.available",
                { version: data.latest_version },
              )}
            </Button>
          )}
          <RecipeDescription text={data.bundle.payload.description} />
          {aliases.length > 0 && (
            <p className="text-sm break-words">
              {t("assetLibrary.bindAliases", { aliases: aliases.join(", ") })}
            </p>
          )}
          <ParameterFields
            definitions={data.bundle.payload.parameterDefinitions}
            value={value.params}
            disabled={disabled}
            onChange={(params) => onChange({ ...value, params })}
          />
          <Collapsible open={open} onOpenChange={setOpen}>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost" size="sm">
                {t("plans.versions")}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-3">
              <RecipeReference
                key={data.id + data.version}
                id={data.id}
                version={data.version}
                kind={data.kind}
              />
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link to={recipeVersionHref(value.recipe_id, value.version)}>
                    {t("subscriptionBindings.openAsset")}
                  </Link>
                </Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={t("recipes.previous")}
                      disabled={disabled || data.previous_version == null}
                      onClick={() =>
                        onChange({ ...value, version: data.previous_version! })
                      }
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("recipes.previous")}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={t("recipes.next")}
                      disabled={disabled || data.next_version == null}
                      onClick={() =>
                        onChange({ ...value, version: data.next_version! })
                      }
                    >
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("recipes.next")}</TooltipContent>
                </Tooltip>
              </div>
              <AssetCode payload={data.bundle.payload} />
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}
    </QueryView>
  );
}
