import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { Button } from "../../components/ui/button";
import { presetKeys, resolvers } from "../subscription-library/profile-presets";

export function ProfileCatalog() {
  const { t } = useTranslation();
  return (
    <Collapsible className="my-4 rounded-lg border">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          className="w-full justify-between py-5"
          variant="ghost"
        >
          {t("rulePacks.catalog")}
          <ChevronDown />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-4 px-4 pt-1 pb-4">
        <p className="text-sm text-muted-foreground">{t("rulePacks.where")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {(["rulePacks", "clientDns"] as const).map((group) => (
            <section key={group} className="grid content-start gap-2">
              <h3>{t(group + ".title")}</h3>
              {(group === "rulePacks"
                ? presetKeys
                : Object.keys(resolvers)
              ).map((key) => (
                <div key={key} className="text-sm">
                  <strong>{t(group + "." + key)}</strong>
                  <p className="text-muted-foreground">
                    {t(group + "." + key + "Hint")}
                  </p>
                </div>
              ))}
            </section>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
