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
import { Heading } from "../../components/ui/common";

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
      <Heading
        title={t("recipes.title")}
        description={tabs.find((tab) => tab.value === active)!.hint}
        action={
          active === "mine" && (
            <Button asChild variant="outline">
              <Link to="/automation?task=assets">
                <Upload aria-hidden="true" /> {t("recipes.uploadTitle")}
              </Link>
            </Button>
          )
        }
      />
      <Tabs
        value={active}
        onValueChange={(value) =>
          setSearch(value === "mine" ? {} : { catalog: value })
        }
        className="panel min-w-0 gap-4"
      >
        <TabsList
          variant="line"
          aria-label={t("recipes.title")}
          className="h-auto justify-start max-sm:w-full max-sm:flex-nowrap max-sm:items-stretch"
        >
          {tabs.map(({ value, Icon, title }) => (
            <TabsTrigger key={value} value={value} className="max-sm:min-w-0 max-sm:h-auto! max-sm:min-h-11 max-sm:px-1! max-sm:whitespace-normal max-sm:leading-5!">
              <Icon aria-hidden="true" className="max-sm:hidden" /> {title}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={active} className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 border-b pb-4">
            <Label htmlFor="recipe-type">{t("assetLibrary.filter")}</Label>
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
              <option value="all">{t("assetLibrary.all")}</option>
              <option value="template">
                {t("assetLibrary.typeNames.template")}
              </option>
              <option value="script">
                {t("assetLibrary.typeNames.script")}
              </option>
            </SelectField>
          </div>
          {children}
        </TabsContent>
      </Tabs>
    </>
  );
}
