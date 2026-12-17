import { groupCompatibility } from "@palsproxy/contracts";
import { ClashImportButton } from "./clash-import";
import { nodeSlot, sourceSlot } from "../subscription-library/plan-reuse";
import { readPlan } from "../subscription-library/local-routing";
import { FitPlan } from "./fit-plan";
import { templateAliases } from "./template-aliases";
import { parseTemplateSource } from "@palsproxy/subscriptions/template-source";
import { BookOpen, Code2, FlaskConical, History, Layers } from "lucide-react";
import { ApplyRecipeToSubscriptions } from "./apply-all";
import { siteDateTimeFormat } from "../../i18n";
import { DeleteRecipe } from "./delete";
import { RecipeSharing } from "./sharing";
import { RecipeVersions } from "./versions";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  recipeVersionContentSchema,
  recipeDraftTemplateSchema,
} from "@palsproxy/contracts";
import { RecipeDescription, RecipeReference } from "./recipe-reference";
import { ResourcePage } from "../../components/resource-page";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { AssetCode } from "./asset-code";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { QueryView, queryAccessDenied } from "../circle/common";
import { useCircleQuery } from "../circle/hooks";
import { RecipePreview } from "./preview";
import { RecipeParameterSummary } from "./parameter-summary";
import { recipeListHref, recipeVersionHref } from "./links";

const recipeTabs = [
  { value: "overview", Icon: BookOpen },
  { value: "code", Icon: Code2 },
  { value: "test", Icon: FlaskConical },
  { value: "versions", Icon: History },
];

export function RecipeDetail() {
  const { id = "", version = "" } = useParams();
  const [search, setSearch] = useSearchParams();
  const revisionSearch = new URLSearchParams(search);
  revisionSearch.set("tab", "versions");
  const { t, i18n } = useTranslation();
  const rawTab = search.get("tab") ?? "overview";
  const tab = ["overview", "code", "versions", "test"].includes(rawTab)
    ? rawTab
    : "overview";
  const [testVisited, setTestVisited] = useState(tab === "test");
  const query = useCircleQuery(
    `/recipes/${encodeURIComponent(id)}/versions/${encodeURIComponent(version)}`,
    recipeVersionContentSchema,
  );
  const data = queryAccessDenied(query) ? undefined : query.data;
  const template =
    data?.bundle.payload.kind === "template"
      ? parseTemplateSource(data.bundle.payload)
      : undefined;
  const draftOnly =
    template !== undefined &&
    recipeDraftTemplateSchema.safeParse(template).success;
  const latestVersion = data?.latest_version ?? data?.version;
  const aliases = templateAliases(template);
  const requiredAliases = aliases.filter(
    (a) => !nodeSlot.test(a) && !sourceSlot.test(a),
  );
  const slots = aliases.length - requiredAliases.length;
  const plan = readPlan(data?.bundle.payload);
  return (
    <ResourcePage
      backTo={recipeListHref(search)}
      title={data?.name ?? t("shell.recipeDetail")}
      description={t("recipes.readOnly")}
      action={
        data &&
        (draftOnly ? (
          <span>{t("plans.draftOnly")}</span>
        ) : data.version === latestVersion ? (
          <div className="flex flex-wrap gap-2">
            {template !== undefined && (
              <FitPlan fit={id + ":" + data.version} name={data.name} />
            )}
            {!slots && (
              <Button asChild variant={tab === "test" ? "outline" : "default"}>
                <Link to={recipeVersionHref(id, data.version).concat("/apply")}>
                  <Layers aria-hidden="true" />
                  {t("assetApply.open")}
                </Link>
              </Button>
            )}
            {template !== undefined && data.revision && (
              <ClashImportButton
                key={data.id + ":" + data.version}
                versionOf={{
                  id: data.id,
                  revision: data.revision,
                  name: data.name,
                }}
              />
            )}
            <ApplyRecipeToSubscriptions
              key={data.version}
              id={id}
              version={data.version}
            />
          </div>
        ) : (
          <Button asChild>
            <Link to={recipeVersionHref(id, latestVersion ?? data.version)}>
              {t("assetLibrary.currentDraft")}
            </Link>
          </Button>
        ))
      }
      className="min-w-0"
    >
      <QueryView query={query}>
        {data && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{t("recipes." + data.kind)}</Badge>
              <span className="text-sm text-muted-foreground">
                {data.version === latestVersion
                  ? t("assetLibrary.draft")
                  : t("assetLibrary.previousVersion")}
              </span>
              <RecipeReference
                key={data.id + data.version}
                id={data.id}
                version={data.version}
                kind={data.kind}
              />
            </div>
            <RecipeDescription text={data.bundle.payload.description} />
            <Tabs
              value={tab}
              onValueChange={(value) => {
                if (value === "test") setTestVisited(true);
                setSearch((previous) => {
                  const next = new URLSearchParams(previous);
                  next.set("tab", value);
                  return next;
                });
              }}
              className="min-w-0"
            >
              <TabsList
                variant="line"
                className="h-auto flex-wrap justify-start max-sm:w-full max-sm:flex-nowrap max-sm:items-stretch"
              >
                {recipeTabs
                  .filter(
                    ({ value }) => value !== "versions" || tab === "versions",
                  )
                  .map(({ value, Icon }) => (
                    <TabsTrigger
                      key={value}
                      value={value}
                      className="max-sm:min-w-0 max-sm:h-auto! max-sm:min-h-11 max-sm:px-1! max-sm:whitespace-normal max-sm:leading-5!"
                    >
                      <Icon aria-hidden="true" className="max-sm:hidden" />
                      {t("assetLibrary.tabs." + value)}
                    </TabsTrigger>
                  ))}
              </TabsList>
              <TabsContent value="overview" className="panel space-y-5">
                <h2>{t("assetLibrary.tabs.overview")}</h2>
                {plan && (
                  <div className="grid gap-1 text-sm">
                    <strong>
                      {t("clashFile.summary", {
                        groups: plan.groups.length,
                        rules: plan.rules.length,
                        slots,
                      })}
                    </strong>
                    <p className="break-words">
                      {plan.groups.map((g) => g.name).join(" · ")}
                    </p>
                    {!!slots && (
                      <p className="text-muted-foreground">
                        {t("clashFile.bind")}
                      </p>
                    )}
                    {["sing-box", "surge"].map(target => {
                      const issue = groupCompatibility(target, plan.groups);
                      return issue ? <p key={target}>{t("errors." + issue)}</p> : null;
                    })}
                    {plan.rules.some((r) => r.type === "GEOIP") && (
                      <p>{t("errors.sing_box_unsupported_geoip")}</p>
                    )}
                  </div>
                )}
                <p className="text-sm text-muted-foreground">
                  {t("assetLibrary.draftHint")}
                </p>
                <p className="text-sm">
                  {t("assetLibrary.uploaded", {
                    time: siteDateTimeFormat(i18n.language, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(data.created_at)),
                  })}
                </p>
                {!!requiredAliases.length && (
                  <p className="text-sm break-words">
                    {t("sourceAliases.required", {
                      aliases: requiredAliases.join(", "),
                    })}
                  </p>
                )}
                <RecipeParameterSummary
                  definitions={data.bundle.payload.parameterDefinitions}
                />
                <RecipeSharing id={id} version={data.version} />
                <div className="flex flex-wrap gap-2 border-t pt-3">
                  <Button asChild variant="ghost">
                    <Link
                      to={recipeVersionHref(id, data.version, revisionSearch)}
                    >
                      <History aria-hidden="true" />
                      {t("assetLibrary.revisionDetails")}
                    </Link>
                  </Button>
                  <DeleteRecipe id={id} name={data.name} />
                </div>
              </TabsContent>
              <TabsContent value="code" className="min-w-0">
                <AssetCode payload={data.bundle.payload} />
              </TabsContent>
              <TabsContent value="versions" className="panel space-y-4">
                <h2>{t("assetLibrary.tabs.versions")}</h2>
                <p className="text-sm text-muted-foreground">
                  {t("assetLibrary.fixedHint")}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {data.previous_version != null && (
                    <Button asChild variant="outline">
                      <Link
                        to={recipeVersionHref(
                          id,
                          data.previous_version!,
                          search,
                        )}
                      >
                        {t("recipes.previous")}
                      </Link>
                    </Button>
                  )}
                  <span>{t("recipes.version", { version: data.version })}</span>
                  {data.next_version != null && (
                    <Button asChild variant="outline">
                      <Link
                        to={recipeVersionHref(id, data.next_version!, search)}
                      >
                        {t("recipes.next")}
                      </Link>
                    </Button>
                  )}
                </div>
                <RecipeVersions id={id} current={data.version} />
                <DeleteRecipe id={id} name={data.name} />
              </TabsContent>
              <TabsContent
                value="test"
                forceMount
                className="panel min-w-0 data-[state=inactive]:hidden"
              >
                {(tab === "test" || testVisited) && (
                  <RecipePreview
                    readReady={!query.isError && !query.isFetching}
                    key={id + ":" + version}
                    id={id}
                    version={data.version}
                    definitions={data.bundle.payload.parameterDefinitions}
                    requiredAliases={requiredAliases}
                    requiresScript={draftOnly}
                  />
                )}
              </TabsContent>
            </Tabs>
          </>
        )}
      </QueryView>
    </ResourcePage>
  );
}
