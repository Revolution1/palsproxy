import { LocalDnsList } from "../subscription-library/client-dns";
import { dnsChoices, dnsPresets } from "../subscription-library/dns-model";
import {
  BookOpen,
  Boxes,
  Braces,
  Folder,
  Globe,
  ListFilter,
  Network,
  Upload,
  Users,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { Button } from "../../components/ui/button";
import { SelectField } from "../../components/fields";
import { ClashImportButton } from "./clash-import";
import { RecipeList } from "./list";
import { SharedRecipes } from "./shared";
import { BuiltinRecipes } from "./builtins";
import { PresetLibrary, FitPlan } from "./fit-plan";
import { groupTypes } from "../subscription-library/plan-reuse";
import { presetKeys } from "../subscription-library/profile-presets";

const parts = {
  plans: Boxes,
  groups: Network,
  rules: ListFilter,
  dns: Globe,
  scripts: Braces,
};
type Part = keyof typeof parts;
const scopes = { builtin: BookOpen, mine: Folder, shared: Users };

function BuiltinSection({ part }: { part: Part }) {
  const { t } = useTranslation();
  if (part === "plans")
    return (
      <>
        <PresetLibrary />
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-medium">
            {t("reuse.examples")}
          </summary>
          <BuiltinRecipes kind="template" />
        </details>
      </>
    );
  if (part === "scripts") return <BuiltinRecipes kind="script" />;
  const keys =
    part === "groups" ? groupTypes : part === "rules" ? presetKeys : dnsChoices;
  const section =
    part === "groups"
      ? "composer"
      : part === "rules"
        ? "rulePacks"
        : "clientDns";
  return (
    <div className="grid min-w-0 gap-3 md:grid-cols-2">
      {keys.map((key) => {
        const group = (dnsPresets as readonly string[]).includes(key)
          ? "dnsUI"
          : section;
        const name = t(group + "." + key);
        return (
          <div
            key={key}
            className="grid min-w-0 content-start gap-1 rounded-lg border p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm">{name}</strong>
              <FitPlan part={part} fit={key} name={name} />
            </div>
            <p className="text-sm leading-6 text-muted-foreground">
              {t(
                part === "groups"
                  ? "copyFlow." + key
                  : group + "." + key + "Hint",
              )}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export function RecipeCatalog() {
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const part =
    (Object.keys(parts) as Part[]).find((k) => k === search.get("part")) ??
    (search.get("kind") === "script" ? "scripts" : "plans");
  const scope =
    part === "dns"
      ? "builtin"
      : (Object.keys(scopes).find((k) => k === search.get("catalog")) ?? "all");
  function change(next: string, filter: string) {
    setSearch({
      part: next,
      ...(filter === "all" || next === "dns" ? {} : { catalog: filter }),
    });
  }
  const kind = part === "scripts" ? "script" : "template";
  return (
    <>
      <div className="page-heading">
        <h1>{t("recipes.title")}</h1>
        <div className="flex flex-wrap gap-2">
          <ClashImportButton />
          <Button asChild variant="ghost" size="sm">
            <Link
              to="/automation?task=assets"
              aria-label={t("recipes.uploadTitle")}
            >
              <Upload aria-hidden />
              {t("assetLibrary.uploadGuide")}
            </Link>
          </Button>
        </div>
      </div>
      <Tabs
        value={part}
        onValueChange={(v) => change(v, part === "dns" ? "all" : scope)}
        className="recipe-catalog min-w-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b">
          <div className="min-w-0 max-sm:w-full">
            <TabsList
              variant="line"
              className="h-auto max-w-full flex-wrap justify-start gap-x-2"
              aria-label={t("recipes.title")}
            >
              {Object.entries(parts).map(([k, Icon]) => (
                <TabsTrigger
                  key={k}
                  value={k}
                  className="min-h-11 max-sm:px-1!"
                >
                  <Icon aria-hidden className="max-sm:hidden" />
                  {t("copyFlow." + k)}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {part !== "dns" && (
            <div className="mb-1 min-w-36 max-sm:w-full">
              <SelectField
                aria-label={t("copyFlow.filter")}
                value={scope}
                onChange={(e) => change(part, e.target.value)}
              >
                {["all", ...Object.keys(scopes)].map((k) => (
                  <option value={k} key={k}>
                    {t("copyFlow." + k)}
                  </option>
                ))}
              </SelectField>
            </div>
          )}
        </div>
        <TabsContent value={part} className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {t("copyFlow." + part + "Hint")}
            </p>
            {(part === "groups" || part === "rules" || part === "dns") && (
              <FitPlan part={part} fit="other" name={t("copyFlow.other")} />
            )}
          </div>
          {part === "dns" && (
            <LocalDnsList
              choose={(id, name) => (
                <FitPlan fit={"local-" + id} name={name} part="dns" />
              )}
            />
          )}
          {(Object.keys(scopes) as (keyof typeof scopes)[])
            .filter((k) => scope === "all" || scope === k)
            .map((k) => {
              const Icon = scopes[k];
              return (
                <section className="grid min-w-0 gap-3" key={k}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Icon
                      className="size-4 text-muted-foreground"
                      aria-hidden
                    />
                    <h2 className="m-0! text-base!">{t("copyFlow." + k)}</h2>
                    {k === "mine" &&
                      (part === "rules" || part === "groups") && (
                        <span className="text-xs text-muted-foreground">
                          {t("copyFlow.extract")}
                        </span>
                      )}
                    {k === "shared" && (
                      <span className="text-xs text-muted-foreground">
                        {t("copyFlow.sharedHint")}
                      </span>
                    )}
                  </div>
                  {k === "builtin" ? (
                    <BuiltinSection part={part} />
                  ) : k === "mine" ? (
                    <RecipeList kind={kind} part={part} />
                  ) : (
                    <SharedRecipes kind={kind} />
                  )}
                </section>
              );
            })}
        </TabsContent>
      </Tabs>
    </>
  );
}
