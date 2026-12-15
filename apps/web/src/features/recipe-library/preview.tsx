import { SourceAliasFields } from "../../components/source-alias-fields";
import { ParameterFields } from "./parameter-fields";
import type {
  RecipeParameterDefinition,
  RecipeParameters,
  SubscriptionInput,
  SubscriptionTarget,
} from "@palsproxy/contracts";
import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  sourcesResponseSchema,
  isNodeListTarget,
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
import { Layers3, Play, SlidersHorizontal } from "lucide-react";
import { OutputFormat } from "../subscription-library/output-format";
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
    [target, setTarget] = useState<SubscriptionTarget>("clash-meta"),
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
            target,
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
    <section className="grid min-w-0 gap-5">
      <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <h2>{t("recipes.previewTitle")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("recipes.previewHint")}
          </p>
        </div>
        <Button
          className="justify-self-start"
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
          <Play aria-hidden />
          {t(mutation.isPending ? "recipes.running" : isNodeListTarget(target) ? "recipes.previewNodes" : "recipes.run")}
        </Button>
      </div>
      <Feedback error={mutation.error} />
      {result && <PreviewResult data={result} sourceIds={selected} />}
      <div className="grid min-w-0 gap-6 border-y py-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <section className="grid min-w-0 content-start gap-3">
          <h3 className="flex items-center gap-2">
            <Layers3 aria-hidden className="size-4 text-info" />
            {t("subscriptions.chooseSources")}
          </h3>
          <QueryView query={query}>
            <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
              {query.data?.items.map((source) => (
                <label
                  key={source.id}
                  className="flex items-center gap-2 text-sm"
                >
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              {t("recipes.selected", { count: number.format(selected.length) })}
            </p>
            <Button
              variant="ghost"
              size="sm"
              disabled={!selected.length || mutation.isPending}
              onClick={() => change([])}
            >
              {t("recipes.clear")}
            </Button>
          </div>
          {!!requiredAliases.length && (
            <p className="text-sm">
              {t("sourceAliases.required", {
                aliases: requiredAliases.join(", "),
              })}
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
        </section>
        <section className="grid min-w-0 content-start gap-3 xl:border-l xl:pl-6">
          <h3 className="flex items-center gap-2">
            <SlidersHorizontal aria-hidden className="size-4 text-purpose" />
            {t("subscriptionOverview.processing")}
          </h3>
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
          <OutputFormat
            value={target}
            disabled={mutation.isPending}
            onChange={(value) => {
              setTarget(value);
              mutation.reset();
            }}
          />
        </section>
      </div>
    </section>
  );
}
