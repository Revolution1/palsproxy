import { Code2, Download, FileJson, Layers, ListChecks, Radio, Server } from "lucide-react";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/button";

const tasks = [
  { value: "sources", Icon: Radio },
  { value: "subscriptions", Icon: Layers },
  { value: "assets", Icon: Code2 },
  { value: "machines", Icon: Server },
];

export function AutomationGuide() {
  const { t } = useTranslation();
  return (
    <section className="rounded-lg border p-4 space-y-4">
      <h2>{t("automationGuide.title")}</h2>
      <p className="hint">{t("automationGuide.description")}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <a href="/downloads/palsproxy-skill.tar.gz" download>
            <Download aria-hidden="true" /> {t("automationGuide.download")}
          </a>
        </Button>
        <Button asChild variant="outline">
          <a href="/api/v1/capabilities" target="_blank" rel="noreferrer">
            <ListChecks aria-hidden="true" />
            {t("automationGuide.capabilities")}
          </a>
        </Button>
        <Button asChild variant="outline">
          <a href="/api/v1/openapi.json" target="_blank" rel="noreferrer">
            <FileJson aria-hidden="true" /> OpenAPI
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
          {tasks.map(({ value: task, Icon }) => (
            <TabsTrigger key={task} value={task}>
              <Icon aria-hidden="true" />
              {t("automationTasks." + task + ".title")}
            </TabsTrigger>
          ))}
        </TabsList>
        {tasks.map(({ value: task }) => (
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
