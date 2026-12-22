import { useTranslation } from "react-i18next";
import { siteSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "./hooks";
import { QueryView } from "./common";
import { RefreshEgresses } from "./refresh-egresses";
import { SiteEditor } from "./site-editor";
export function SiteSettings() {
  const { t } = useTranslation();
  const query = useCircleQuery("/admin/site", siteSchema);
  return (
    <section className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("circle.site")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("siteSettings.intro")}
        </p>
      </header>
      <QueryView query={query} layout="form">
        {query.data && <SiteEditor site={query.data} />}
      </QueryView>
      {query.data && <RefreshEgresses />}
    </section>
  );
}
