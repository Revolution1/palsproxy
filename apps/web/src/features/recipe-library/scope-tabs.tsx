import { BookOpen, Folder, Users } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
export function RecipeScopeTabs() {
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  return (
    <Tabs
      value={
        ["shared", "builtin"].includes(search.get("catalog") ?? "")
          ? search.get("catalog")!
          : "mine"
      }
      onValueChange={(value) =>
        setSearch((previous) => {
          const next = new URLSearchParams(previous);
          next.delete("cursor");
          if (value !== "mine") next.set("catalog", value);
          else next.delete("catalog");
          return next;
        })
      }
    >
      <TabsList className="h-auto flex-wrap">
        <TabsTrigger value="builtin">
          <BookOpen aria-hidden="true" /> {t("assetBuiltins.catalog")}
        </TabsTrigger>
        <TabsTrigger value="mine">
          <Folder aria-hidden="true" /> {t("assetLibrary.mine")}
        </TabsTrigger>
        <TabsTrigger value="shared">
          <Users aria-hidden="true" /> {t("assetSharing.catalog")}
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

export function RecipeTypeTabs() {
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  return (
    <Tabs
      value={search.get("kind") ?? "all"}
      onValueChange={(value) =>
        setSearch((previous) => {
          const next = new URLSearchParams(previous);
          next.delete("cursor");
          if (value === "all") next.delete("kind");
          else next.set("kind", value);
          return next;
        })
      }
    >
      <TabsList className="h-auto flex-wrap">
        {["all", "template", "script"].map((value) => (
          <TabsTrigger key={value} value={value}>
            {t(
              value === "all"
                ? "assetLibrary.all"
                : "assetLibrary.typeNames." + value,
            )}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
