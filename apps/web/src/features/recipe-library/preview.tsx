import { SourceAliasFields } from "../../components/source-alias-fields";
import { ParameterFields } from "./parameter-fields";
import type {
  RecipeParameterDefinition,
  RecipeParameters,
  SubscriptionInput,
} from "@palsproxy/contracts";
import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  sourcesResponseSchema,
  recipePreviewSchema,
  outputInputsSchema,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import {
  QueryView,
  Feedback,
  Pager,
  queryAccessDenied,
} from "../circle/common";
import { Button } from "../../components/ui/button";
import { CheckField } from "../../components/fields";
import { api } from "../../lib/api";
import { HelpTip } from "../../components/help-tip";
import { PreviewResult } from "./preview-result";
import { TemplatePicker } from "../subscription-library/template-picker";
export function RecipePreview({
  id,
  version,
  definitions,
  requiresScript = false,
  requiredAliases = [],
  readReady = true,
}: {
  readReady?: boolean;
  id: string;
  version: number;
  definitions?: Record<string, RecipeParameterDefinition>;
  requiresScript?: boolean;
  requiredAliases?: string[];
}) {
  const { t, i18n } = useTranslation(),
    [aliases, setAliases] = useState<Record<string, string | undefined>>({}),
    [params, setParams] = useState<RecipeParameters>({}),
    [script, setScript] = useState<SubscriptionInput["script"]>(null),
    [cursor, setCursor] = useState(""),
    [selected, setSelected] = useState<string[]>([]);
  const query = useCircleQuery("/sources", sourcesResponseSchema, cursor);
  const mutation = useMutation({
    mutationFn: (ids: string[]) =>
      api(
        "/api/v1/recipes/" + id + "/versions/" + version + "/preview",
        recipePreviewSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            params,
            ...(requiresScript && script
              ? {
                  script: {
                    recipe_id: script.recipe_id,
                    version: script.version,
                  },
                  script_params: script.params ?? {},
                }
              : {}),
            inputs: ids.map((source_id) => ({
              source_id,
              ...(aliases[source_id]
                ? { source_alias: aliases[source_id] }
                : {}),
              required: true,
              selector: { mode: "all" },
            })),
          }),
        },
      ),
  });
  const ready = readReady && !query.isError && !query.isFetching;
  const denied = queryAccessDenied(query);
  useEffect(() => {
    if (!readReady || query.isError) mutation.reset();
    if (denied) {
      setSelected([]);
      setAliases({});
    }
  }, [readReady, query.isError, denied, mutation.reset]);
  const change = (ids: string[]) => {
    setSelected(ids);
    mutation.reset();
  };
  const result = ready && mutation.isSuccess ? mutation.data : undefined;
  const number = new Intl.NumberFormat(i18n.language);
  return (
    <section className="min-w-0 space-y-3 border-t pt-4">
      <h3 className="flex items-center gap-2 font-medium">
        {t("recipes.previewTitle")}
        <HelpTip label={t("recipes.previewTitle")}>
          {t("recipes.previewHint")}
        </HelpTip>
      </h3>
      <p className="text-sm text-muted-foreground">
        {t("recipes.previewHint")}
      </p>
      <QueryView query={query}>
        <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
          {query.data?.items.map((source) => (
            <label key={source.id} className="flex items-center gap-2 text-sm">
              <CheckField
                checked={selected.includes(source.id)}
                disabled={
                  mutation.isPending ||
                  (!selected.includes(source.id) &&
                    source.status !== "active") ||
                  (!selected.includes(source.id) && selected.length >= 50)
                }
                onChange={(event) =>
                  change(
                    event.target.checked
                      ? [...selected, source.id]
                      : selected.filter((id) => id !== source.id),
                  )
                }
              />
              <span className="break-all">{source.name}</span>
            </label>
          ))}
          {!query.data?.items.length && <p>{t("recipes.noSources")}</p>}
        </div>
        <Pager
          cursor={cursor}
          next={query.data?.next_cursor}
          onChange={setCursor}
        />
      </QueryView>
      <p className="text-sm">
        {t("recipes.selected", { count: number.format(selected.length) })}
      </p>
      {!!requiredAliases.length && (
        <p className="text-sm">
          {t("sourceAliases.required", { aliases: requiredAliases.join(", ") })}
        </p>
      )}
      {!!selected.length && (
        <SourceAliasFields
          inputs={selected.map((source_id) => ({
            source_id,
            required: true,
            selector: { mode: "all" },
            source_alias: aliases[source_id],
          }))}
          disabled={mutation.isPending}
          onChange={(inputs) => {
            setAliases(
              Object.fromEntries(
                inputs.map((i) => [i.source_id, i.source_alias]),
              ),
            );
            mutation.reset();
          }}
        />
      )}
      <ParameterFields
        definitions={definitions}
        value={params}
        disabled={mutation.isPending}
        onChange={(values) => {
          setParams(values);
          mutation.reset();
        }}
      />
      {requiresScript && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t("recipes.scriptRequired")}
          </p>
          <TemplatePicker
            kind="script"
            value={script ?? null}
            disabled={mutation.isPending}
            onChange={(value) => {
              setScript(value);
              mutation.reset();
            }}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={
            !ready ||
            !selected.length ||
            mutation.isPending ||
            (requiresScript && !script) ||
            requiredAliases.some(
              (alias) => !selected.some((id) => aliases[id] === alias),
            ) ||
            !outputInputsSchema.safeParse(
              selected.map((source_id) => ({
                source_id,
                source_alias: aliases[source_id],
                required: true,
                selector: { mode: "all" },
              })),
            ).success
          }
          onClick={() => {
            if (ready) mutation.mutate([...selected]);
          }}
        >
          {t(mutation.isPending ? "recipes.running" : "recipes.run")}
        </Button>
        <Button
          variant="outline"
          disabled={!selected.length || mutation.isPending}
          onClick={() => change([])}
        >
          {t("recipes.clear")}
        </Button>
      </div>
      <Feedback error={mutation.error} />
      {result && <PreviewResult data={result} sourceIds={selected} />}
    </section>
  );
}
