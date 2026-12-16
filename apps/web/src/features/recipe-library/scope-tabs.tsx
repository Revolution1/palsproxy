import type { ReactNode } from "react";
import { BookOpen, Folder, Users, Upload } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { Button } from "../../components/ui/button";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";

export function RecipeCatalog({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const scope = search.get("catalog");
  const active = scope === "builtin" || scope === "shared" ? scope : "mine";
  const tabs = [
    {
      value: "builtin",
      Icon: BookOpen,
      title: t("assetBuiltins.catalog"),
      hint: t("assetBuiltins.hint"),
    },
    {
      value: "mine",
      Icon: Folder,
      title: t("assetLibrary.mine"),
      hint: t("recipes.hint"),
    },
    {
      value: "shared",
      Icon: Users,
      title: t("assetSharing.catalog"),
      hint: t("assetSharing.catalogHint"),
    },
  ];
  return (
    <>
      <div className="page-heading">
        <h1>{t("recipes.title")}</h1>
        <Button asChild variant="outline">
          <Link
            to="/automation?task=assets"
            aria-label={t("recipes.uploadTitle")}
          >
            <Upload aria-hidden="true" /> {t("assetLibrary.uploadGuide")}
          </Link>
        </Button>
      </div>
      <Tabs
        value={active}
        onValueChange={(value) =>
          setSearch(value === "mine" ? {} : { catalog: value })
        }
        className="recipe-catalog min-w-0"
      >
        <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b">
          <div className="min-w-0 max-sm:w-full">
            <TabsList
              variant="line"
              aria-label={t("recipes.title")}
              className="h-auto justify-start border-0 max-sm:w-full max-sm:flex-nowrap max-sm:items-stretch"
            >
              {tabs.map(({ value, Icon, title }) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="min-h-11 max-sm:min-w-0 max-sm:h-auto! max-sm:min-h-11 max-sm:px-1! max-sm:whitespace-normal max-sm:leading-5!"
                >
                  <Icon aria-hidden="true" className="max-sm:hidden" /> {title}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <div className="recipe-kind mb-2">
            <Label className="sr-only" htmlFor="recipe-type">
              {t("assetLibrary.filter")}
            </Label>
            <SelectField
              id="recipe-type"
              className="w-auto min-w-32"
              value={search.get("kind") ?? "all"}
              onChange={({ target }) => {
                const next = new URLSearchParams(search);
                next.delete("cursor");
                if (target.value === "all") next.delete("kind");
                else next.set("kind", target.value);
                setSearch(next);
              }}
            >
              <option value="all">{t("assetLibrary.allTypes")}</option>
              <option value="template">
                {t("assetLibrary.typeNames.template")}
              </option>
              <option value="script">
                {t("assetLibrary.typeNames.script")}
              </option>
            </SelectField>
          </div>
        </div>
        <TabsContent value={active} className="space-y-4">
          {active !== "mine" && (
            <p className="text-sm text-muted-foreground">
              {tabs.find((tab) => tab.value === active)?.hint}
            </p>
          )}
          {children}
        </TabsContent>
      </Tabs>
    </>
  );
}
