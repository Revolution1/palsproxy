import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  sourceAliasSchema,
  sourceSchema,
  type OutputInputs,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../features/circle/hooks";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
function SourceName({ id }: { id: string }) {
  const { t } = useTranslation();
  const query = useCircleQuery("/sources/" + id, sourceSchema);
  return (
    <span>
      {!query.isError && query.data
        ? query.data.name
        : t("sourceAliases.unavailable")}
    </span>
  );
}
export function SourceAliasFields({
  inputs,
  onChange,
  disabled,
}: {
  inputs: OutputInputs;
  onChange: (inputs: OutputInputs) => void;
  disabled: boolean;
}) {
  const id = useId(),
    { t } = useTranslation();
  return (
    <section className="space-y-3 rounded-lg border p-3">
      <h3>{t("sourceAliases.title")}</h3>
      <p className="text-sm text-muted-foreground">{t("sourceAliases.hint")}</p>
      {inputs.map((input, index) => {
        const invalid =
          !!input.source_alias &&
          (!sourceAliasSchema.safeParse(input.source_alias).success ||
            inputs.some(
              (other) =>
                other.source_id !== input.source_id &&
                other.source_alias === input.source_alias,
            ));
        return (
          <div key={input.source_id} className="space-y-2">
            <Label htmlFor={id + input.source_id}>
              {t("sourceAliases.label", { index: index + 1 })} ·{" "}
              <SourceName id={input.source_id} />
            </Label>
            <Input
              id={id + input.source_id}
              aria-label={t("sourceAliases.label", { index: index + 1 })}
              aria-invalid={invalid}
              aria-describedby={
                invalid ? id + input.source_id + "error" : undefined
              }
              disabled={disabled}
              maxLength={48}
              value={input.source_alias ?? ""}
              onChange={(e) =>
                onChange(
                  inputs.map((v) =>
                    v.source_id === input.source_id
                      ? { ...v, source_alias: e.target.value || undefined }
                      : v,
                  ),
                )
              }
            />
            {invalid && (
              <p
                role="alert"
                id={id + input.source_id + "error"}
                className="text-sm text-destructive"
              >
                {t("sourceAliases.invalid")}
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}
