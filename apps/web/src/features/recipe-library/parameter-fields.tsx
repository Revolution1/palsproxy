import { ParameterConstraints } from "./parameter-constraints";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  resolveRecipeParameters,
  type RecipeParameterDefinition,
  type RecipeParameters,
} from "@palsproxy/contracts";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { SelectField } from "../../components/fields";

/** Values belong to the parent's draft; defaults are displayed without saving overrides. */
export function ParameterFields({
  definitions = {},
  value = {},
  onChange,
  disabled,
}: {
  definitions?: Record<string, RecipeParameterDefinition>;
  value?: RecipeParameters;
  onChange: (value: RecipeParameters) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  if (!Object.keys(definitions).length && !Object.keys(value).length)
    return null;
  const unknown = Object.keys(value).filter(
    (name) => !Object.hasOwn(definitions, name),
  );
  return (
    <section
      className="min-w-0 space-y-3 border-t pt-3"
      aria-label={t("recipeParameters.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium">{t("recipeParameters.title")}</h4>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={disabled || !Object.keys(value).length}
          onClick={() => onChange({})}
        >
          {t("recipeParameters.resetAll")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("recipeParameters.hint")}
      </p>
      {!!unknown.length && (
        <div className="space-y-2 rounded-md border border-destructive/30 p-3">
          <p role="alert" className="text-sm text-destructive">
            {t("recipeParameters.unknown")}
          </p>
          <p className="break-words text-xs text-muted-foreground">
            {unknown.join(", ")}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() =>
              onChange(
                Object.fromEntries(
                  Object.entries(value).filter(([name]) =>
                    Object.hasOwn(definitions, name),
                  ),
                ),
              )
            }
          >
            {t("recipeParameters.removeUnknown")}
          </Button>
        </div>
      )}
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        {Object.entries(definitions).map(([name, definition]) => (
          <ParameterField
            key={name}
            name={name}
            definition={definition}
            value={value}
            disabled={disabled}
            onChange={onChange}
          />
        ))}
      </div>
    </section>
  );
}
function ParameterField({
  name,
  definition,
  value,
  onChange,
  disabled,
}: {
  name: string;
  definition: RecipeParameterDefinition;
  value: RecipeParameters;
  onChange: (value: RecipeParameters) => void;
  disabled: boolean;
}) {
  const id = useId(),
    { t } = useTranslation();
  const overridden = Object.hasOwn(value, name);
  const current = overridden ? value[name] : definition.default;
  let invalid = false;
  try {
    resolveRecipeParameters(
      { [name]: definition },
      overridden ? { [name]: value[name] } : {},
    );
  } catch {
    invalid = true;
  }
  const set = (next: string | number | boolean) =>
    onChange({ ...value, [name]: next });
  const reset = () => {
    const next = { ...value };
    delete next[name];
    onChange(next);
  };
  const [rawNumber, setRawNumber] = useState(
    current === undefined ? "" : String(current),
  );
  useEffect(() => {
    setRawNumber((previous) =>
      typeof current === "number" &&
      previous.trim() !== "" &&
      Number(previous) === current
        ? previous
        : current === undefined
          ? ""
          : String(current),
    );
  }, [current]);
  const options =
    definition.type === "boolean"
      ? [false, true]
      : definition.type === "string"
        ? definition.enum
        : undefined;
  const attrs = {
    id,
    disabled,
    "aria-invalid": invalid,
    "aria-describedby": id + "-help",
  };
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <Label htmlFor={id} className="break-words leading-5">
          {definition.label}
          {definition.required ? " *" : ""}
        </Label>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 shrink-0 px-2 text-xs"
          disabled={disabled || !overridden}
          onClick={reset}
          aria-label={t("recipeParameters.resetField", {
            label: definition.label,
          })}
        >
          {t("recipeParameters.reset")}
        </Button>
      </div>
      {options ? (
        <SelectField
          {...attrs}
          value={
            current === undefined || !options.includes(current as never)
              ? "unset"
              : String(options.indexOf(current as never))
          }
          onChange={(event) => {
            const next = options[Number(event.target.value)];
            if (next !== undefined) set(next);
          }}
        >
          <option value="unset" disabled>
            {t("recipeParameters.choose")}
          </option>
          {options.map((option, index) => (
            <option key={index} value={String(index)}>
              {typeof option === "boolean"
                ? t(option ? "recipeParameters.yes" : "recipeParameters.no")
                : option || t("recipeParameters.empty")}
            </option>
          ))}
        </SelectField>
      ) : (
        <Input
          {...attrs}
          type="text"
          inputMode={definition.type === "number" ? "decimal" : undefined}
          value={
            definition.type === "number"
              ? rawNumber
              : current === undefined
                ? ""
                : String(current)
          }
          maxLength={
            definition.type === "string" ? (definition.maxLength ?? 1024) : 1024
          }
          onChange={(event) => {
            const raw = event.target.value;
            if (definition.type === "number") setRawNumber(raw);
            // Keep incomplete numbers as invalid draft values; never silently save a stale number or default.
            set(
              definition.type === "number" &&
                raw.trim() !== "" &&
                Number.isFinite(Number(raw))
                ? Number(raw)
                : raw,
            );
          }}
        />
      )}
      <div
        id={id + "-help"}
        className="space-y-1 text-xs text-muted-foreground"
      >
        {definition.description && (
          <p className="break-words">{definition.description}</p>
        )}
        <p>
          {t(
            overridden
              ? "recipeParameters.override"
              : definition.default !== undefined
                ? "recipeParameters.default"
                : definition.required
                  ? "recipeParameters.required"
                  : "recipeParameters.optional",
          )}
        </p>
        <ParameterConstraints definition={definition} />
        {invalid && (
          <p className="text-destructive">{t("recipeParameters.invalid")}</p>
        )}
      </div>
    </div>
  );
}
