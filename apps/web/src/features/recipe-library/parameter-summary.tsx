import { recipeText } from "./recipe-reference";
import { ParameterConstraints } from "./parameter-constraints";
import { useTranslation } from "react-i18next";
import type { RecipeParameterDefinition } from "@palsproxy/contracts";
import { Badge } from "../../components/ui/badge";

export function RecipeParameterSummary({
  definitions,
}: {
  definitions?: Record<string, RecipeParameterDefinition>;
}) {
  const { t, i18n } = useTranslation();
  const entries = Object.entries(definitions ?? {});
  return (
    <div className="space-y-3">
      <h3 className="font-medium">{t("assetLibrary.parameters")}</h3>
      {!entries.length && (
        <p className="text-sm text-muted-foreground">
          {t("assetLibrary.noParameters")}
        </p>
      )}
      <dl className="divide-y divide-border">
        {entries.map(([name, definition]) => (
          <div
            key={name}
            className="min-w-0 space-y-2 py-3 first:pt-0 last:pb-0"
          >
            <dt className="flex flex-wrap items-center gap-2 font-medium">
              <span className="break-words">{recipeText(definition.label, i18n.language)}</span>
              {name !== recipeText(definition.label, i18n.language) && (
                <code className="break-all text-xs text-muted-foreground">
                  {name}
                </code>
              )}
              <Badge variant="outline">
                {t("assetLibrary.types." + definition.type)}
              </Badge>
              {definition.required && (
                <Badge variant="secondary">{t("assetLibrary.required")}</Badge>
              )}
            </dt>
            {definition.description && (
              <dd className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
                {recipeText(definition.description, i18n.language)}
              </dd>
            )}
            <dd className="space-y-1 break-words text-sm text-muted-foreground">
              <ParameterConstraints definition={definition} />
              <p>
                {t(
                  definition.default !== undefined
                    ? "recipeParameters.defaultBehavior"
                    : definition.required
                      ? "recipeParameters.required"
                      : "recipeParameters.optional",
                )}
              </p>
            </dd>
            <dd className="break-all text-sm">
              {t("assetLibrary.default")}:{" "}
              {definition.default === undefined
                ? t("assetLibrary.noDefault")
                : typeof definition.default === "boolean"
                  ? t(
                      definition.default
                        ? "historyPreview.true"
                        : "historyPreview.false",
                    )
                  : typeof definition.default === "number"
                    ? new Intl.NumberFormat(i18n.language).format(
                        definition.default,
                      )
                    : definition.default === ""
                      ? t("historyPreview.empty")
                      : Array.isArray(definition.default)
                        ? definition.default.join(", ")
                        : definition.default}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
