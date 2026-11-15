import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/button";

export function AutomationGuide() {
  const { t } = useTranslation();
  return (
    <section className="rounded-lg border p-4 space-y-4">
      <h2>{t("automationGuide.title")}</h2>
      <p className="hint">{t("automationGuide.description")}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild><a href="/downloads/palsproxy-skill.tar.gz" download>{t("automationGuide.download")}</a></Button>
        <Button asChild variant="outline">
          <a href="/api/v1/capabilities" target="_blank" rel="noreferrer">
            {t("automationGuide.capabilities")}
          </a>
        </Button>
        <Button asChild variant="outline">
          <a href="/api/v1/openapi.json" target="_blank" rel="noreferrer">
            OpenAPI
          </a>
        </Button>
      </div>
      <ol className="list-decimal pl-5 space-y-2">
        <li>{t("automationGuide.install")}</li>
        <li>{t("automationGuide.configure")}</li>
        <li>{t("automationGuide.verifyInstall")}</li>
        <li>{t("automationGuide.discover")}</li>
        <li>{t("automationGuide.review")}</li>
      </ol>
      <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
        {JSON.stringify(
          { PALSPROXY_BASE_URL: window.location.origin },
          null,
          2,
        )}
      </pre>
      <p className="hint">{t("automationGuide.secret")}</p>
      <h3 className="font-medium">{t("automationTasks.title")}</h3>
      <Tabs defaultValue="sources">
        <TabsList className="h-auto flex-wrap justify-start">
          {["sources", "subscriptions", "assets", "machines"].map((task) => (
            <TabsTrigger key={task} value={task}>
              {t("automationTasks." + task + ".title")}
            </TabsTrigger>
          ))}
        </TabsList>
        {["sources", "subscriptions", "assets", "machines"].map((task) => (
          <TabsContent key={task} value={task} className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t("automationTasks." + task + ".permissions")}
            </p>
            <blockquote className="border-l-2 pl-3 text-sm leading-relaxed">
              {t("automationTasks." + task + ".prompt")}
            </blockquote>
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
