import { useTranslation } from "react-i18next";
import type { RecipeParameterDefinition } from "@palsproxy/contracts";
import { Badge } from "../../components/ui/badge";

/** Same version constraints in read-only documentation and editable forms. */
export function ParameterConstraints({
  definition,
}: {
  definition: RecipeParameterDefinition;
}) {
  const { t, i18n } = useTranslation();
  const number = new Intl.NumberFormat(i18n.language);
  if (definition.type === "number")
    return (
      <p>
        {t(
          definition.integer
            ? "recipeParameters.integerRange"
            : "recipeParameters.numberRange",
          {
            min: number.format(definition.minimum ?? -1e9),
            max: number.format(definition.maximum ?? 1e9),
          },
        )}
      </p>
    );
  if (definition.type === "string")
    return (
      <div className="space-y-2">
        <p>
          {t("recipeParameters.lengthRange", {
            min: number.format(definition.minLength ?? 0),
            max: number.format(definition.maxLength ?? 1024),
          })}
        </p>
        {definition.enum && (
          <div className="space-y-1">
            <p>{t("recipeParameters.choices")}</p>
            <ul
              className="flex flex-wrap gap-1.5"
              aria-label={t("recipeParameters.choices")}
            >
              {definition.enum.map((value) => (
                <li key={value} className="min-w-0 max-w-full">
                  <Badge
                    variant="outline"
                    className="max-w-full whitespace-normal break-all"
                  >
                    {value === "" ? t("recipeParameters.empty") : value}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  return null;
}
