import { BookOpen, Code2, FlaskConical, History, Layers } from "lucide-react";
import { ApplyRecipeToSubscriptions } from "./apply-all";
import { siteDateTimeFormat } from "../../i18n";
import { DeleteRecipe } from "./delete";
import { RecipeSharing } from "./sharing";
import { RecipeVersions } from "./versions";
import { lazy, Suspense, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  recipeVersionContentSchema,
  recipeDraftTemplateSchema,
  recipeTemplateSchema,
} from "@palsproxy/contracts";
import { ResourcePage } from "../../components/resource-page";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { Skeleton } from "../../components/ui/skeleton";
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
const HighlightedCode = lazy(() => import("../subscriptions/highlighted-code"));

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
  const latestVersion = data?.latest_version ?? data?.version;
  const requiredAliases = data
    ? data.bundle.payload.kind === "template"
      ? [
          ...new Set(
            recipeTemplateSchema
              .safeParse(JSON.parse(data.bundle.payload.source))
              .data?.groups.flatMap((group) =>
                group.members.flatMap((member) =>
                  member.kind === "nodes" && member.source_alias
                    ? [member.source_alias]
                    : [],
                ),
              ) ?? [],
          ),
        ]
      : []
    : [];
  return (
    <ResourcePage
      backTo={recipeListHref(search)}
      title={data?.name ?? t("recipes.title")}
      description={t("recipes.readOnly")}
      action={
        data && (data.version === latestVersion ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant={tab === "test" ? "outline" : "default"}>
              <Link to={recipeVersionHref(id, data.version).concat("/apply")}>
                <Layers aria-hidden="true" />
                {t("assetApply.open")}
              </Link>
            </Button>
            <ApplyRecipeToSubscriptions key={data.version} id={id} version={data.version} />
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
                  : t("recipes.version", { version: data.version })}
              </span>
            </div>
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
              <TabsList variant="line" className="h-auto flex-wrap justify-start">
                {recipeTabs.filter(({ value }) => value !== "versions" || tab === "versions").map(({ value, Icon }) => (
                  <TabsTrigger key={value} value={value}>
                    <Icon aria-hidden="true" />
                    {t("assetLibrary.tabs." + value)}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value="overview" className="panel space-y-5">
                <h2>{t("assetLibrary.tabs.overview")}</h2>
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
                <RecipeSharing id={id} version={data.version} />
                <RecipeParameterSummary
                  definitions={data.bundle.payload.parameterDefinitions}
                />
                <div className="flex flex-wrap gap-2 border-t pt-3">
                  <Button asChild variant="ghost">
                    <Link to={recipeVersionHref(id, data.version, revisionSearch)}>
                      <History aria-hidden="true" />
                      {t("assetLibrary.revisionDetails")}
                    </Link>
                  </Button>
                </div>
              </TabsContent>
              <TabsContent value="code" className="panel min-w-0 space-y-4">
                <h2>{t("assetLibrary.tabs.code")}</h2>
                <p className="text-sm text-muted-foreground">
                  {data.kind === "script" ? "JavaScript" : "JSON"} ·{" "}
                  {t("recipes.readOnly")}
                </p>
                <pre
                  tabIndex={0}
                  aria-label={t("recipes.code")}
                  className="max-h-[60dvh] min-w-0 max-w-full overflow-auto rounded-md border border-border bg-muted/30 p-3 text-xs"
                >
                  <Suspense fallback={<Skeleton className="h-40 w-full" />}>
                    <HighlightedCode
                      language={data.kind === "script" ? "javascript" : "json"}
                      code={data.bundle.payload.source}
                    />
                  </Suspense>
                </pre>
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
                <DeleteRecipe id={id} />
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
                    requiresScript={
                      data.bundle.payload.kind === "template" &&
                      recipeDraftTemplateSchema.safeParse(
                        JSON.parse(data.bundle.payload.source),
                      ).success
                    }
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
