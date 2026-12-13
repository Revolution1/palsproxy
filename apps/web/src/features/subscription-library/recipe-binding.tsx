import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../../components/ui/tooltip";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { recipeVersionHref } from "../recipe-library/links";
import { ParameterFields } from "../recipe-library/parameter-fields";
import { lazy, Suspense, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  recipeVersionContentSchema,
  type SubscriptionInput,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Skeleton } from "../../components/ui/skeleton";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
const HighlightedCode = lazy(() => import("../subscriptions/highlighted-code"));

export function RecipeBinding({
  value,
  onChange,
  disabled,
}: {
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
  return (
    <QueryView query={query}>
      {data && (
        <div className="min-w-0 space-y-3">
          <p className="text-sm break-words">
            {data.name} · {t("recipes.version", { version: data.version })} ·{" "}
            {t("recipes." + data.kind)}
          </p>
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
            <CollapsibleContent>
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
              <Suspense fallback={<Skeleton className="h-24 w-full" />}>
                <pre
                  tabIndex={0}
                  aria-label={t("recipes.code")}
                  className="min-w-0 max-w-full max-h-[40dvh] overflow-auto rounded-md border bg-muted/30 p-3 text-xs"
                >
                  <HighlightedCode
                    language={data.kind === "script" ? "javascript" : "json"}
                    code={data.bundle.payload.source}
                  />
                </pre>
              </Suspense>
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}
    </QueryView>
  );
}
