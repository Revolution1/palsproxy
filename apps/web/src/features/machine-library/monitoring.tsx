import { useTranslation } from "react-i18next";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { ResourceHistory } from "./resource-history";
import { MachineTraffic } from "./traffic";
import { PresenceHistory } from "./presence-history";
export function MachineMonitoring({ machineId }: { machineId: string }) {
  const { t } = useTranslation();
  return (
    <section
      className="machine-monitoring panel min-w-0 flex flex-col gap-4"
      aria-label={t("machineDetail.monitoring")}
    >
      <h2>{t("machineDetail.monitoring")}</h2>
      <Tabs defaultValue="traffic" className="min-w-0">
        <TabsList variant="line" className="h-auto w-full flex-wrap justify-start">
          {["traffic", "presence", "resources"].map((value) => (
            <TabsTrigger key={value} value={value} className="min-h-9 whitespace-normal text-center">
              {t("machineDetail.metrics." + value)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="traffic">
          <MachineTraffic machineId={machineId} />
        </TabsContent>
        <TabsContent value="presence">
          <PresenceHistory machineId={machineId} />
        </TabsContent>
        <TabsContent value="resources">
          <ResourceHistory machineId={machineId} />
        </TabsContent>
      </Tabs>
    </section>
  );
}
