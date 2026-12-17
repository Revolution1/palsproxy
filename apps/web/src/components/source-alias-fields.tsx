import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  sourceAliasSchema,
  sourceSchema,
  type OutputInputs, type CustomRouting,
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
  sources,
  onChange,
  disabled,
  compact,groups,
}: {
  inputs: OutputInputs;
  sources?: readonly ({ name: string } | undefined)[];
  onChange: (inputs: OutputInputs) => void;
  disabled: boolean;
  compact?: boolean;groups?:CustomRouting["groups"];
}) {
  const id = useId(),
    { t } = useTranslation();
  return (
    <section
      className={
        compact
          ? "grid min-w-0 content-start gap-2"
          : "grid gap-3 rounded-lg border p-3"
      }
    >
      <h3 className="text-sm! font-semibold">{t(compact?"nodeTools.refTitle":"sourceAliases.title")}</h3>
      <p className="text-xs leading-5 text-muted-foreground">
        {t(
          compact
            ? inputs.length
              ? "detailTools.aliasHint"
              : "detailTools.noSources"
            : "sourceAliases.hint",
        )}
      </p>
      {inputs.map((input, index) => {
        const used=groups?.filter(g=>g.members.some(m=>m.kind==="nodes"&&!!input.source_alias&&m.source_alias===input.source_alias));
        const invalid =
          !!input.source_alias &&
          (!sourceAliasSchema.safeParse(input.source_alias).success ||
            inputs.some(
              (other) =>
                other.source_id !== input.source_id &&
                other.source_alias === input.source_alias,
            ));
        return (
          <div
            key={input.source_id}
            className={
              compact
                ? "grid min-w-0 grid-cols-[minmax(0,1fr)_44%] items-center gap-x-3 gap-y-1"
                : "grid gap-2"
            }
          >
            <Label
              className="min-w-0 [overflow-wrap:anywhere]"
              htmlFor={id + input.source_id}
            >
              {!compact &&
                t("sourceAliases.label", { index: index + 1 }) + " · "}
              {sources ? sources[index]?.name ?? t("sourceAliases.unavailable") : <SourceName id={input.source_id} />}
            </Label>
            <Input
              id={id + input.source_id}
              className={compact ? "h-9! min-w-0 font-mono text-sm" : undefined}
              placeholder={compact ? t("detailTools.optional") : undefined}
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
            {!!used?.length&&<p className="col-span-full text-xs text-muted-foreground">{t("nodeTools.usedBy",{names:used.map(g=>g.name).join(" / ")})}</p>}
            {invalid && (
              <p
                role="alert"
                id={id + input.source_id + "error"}
                className="col-span-full text-sm text-destructive"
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
