import {
  Check,
  ChevronDown,
  Copy,
  Download,
  FileJson,
  ListChecks,
  Radio,
  Layers,
  Code2,
  Server,
  BookOpen,
  PanelRightOpen,
  KeyRound,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/button";

import { Modal } from "../../components/ui/common";

const tasks = [
  { value: "subscriptions", Icon: Layers },
  { value: "sources", Icon: Radio },
  { value: "assets", Icon: Code2 },
  { value: "machines", Icon: Server },
];
const skillPath = "/skills/palsproxy/SKILL.md";
const chevron = (
  <ChevronDown
    aria-hidden="true"
    className="size-4 shrink-0 text-muted-foreground group-data-[state=open]:rotate-180"
  />
);

function PromptRow({
  prompt,
  createKey,
  children,
}: {
  prompt?: { label: string; text: string; primary?: boolean };
  createKey?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<"copied" | "failed">();
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="py-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            className="group h-auto! min-w-0 max-w-full shrink! justify-start whitespace-normal! px-1! text-left [overflow-wrap:anywhere] sm:flex-1"
          >
            {chevron}
            {children}
          </Button>
        </CollapsibleTrigger>
        {prompt ? (
          <Button
            size="sm"
            onBlur={() => setStatus(undefined)}
            variant={prompt.primary ? "default" : "outline"}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(prompt.text);
                setStatus("copied");
              } catch {
                setOpen(true);
                setStatus("failed");
              }
            }}
          >
            {status === "copied" ? (
              <Check aria-hidden="true" />
            ) : (
              <Copy aria-hidden="true" />
            )}
            <span aria-live="polite">
              {status === "copied" ? t("common.copied") : prompt.label}
            </span>
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={createKey}>
            <KeyRound aria-hidden="true" />
            {t("automationGuide.create")}
          </Button>
        )}
      </div>
      <CollapsibleContent>
        {status === "failed" && (
          <p role="alert" className="text-sm">
            {t("automationGuide.copyFailed")}
          </p>
        )}
        {prompt ? (
          <blockquote className="mt-2 whitespace-pre-line select-text rounded-md bg-muted p-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
            {prompt.text}
          </blockquote>
        ) : (
          <div className="py-2 sm:pl-16">
            <KeySetup />
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

const origin = window.location.origin;
const variables = { origin, skill: origin + skillPath };

export function KeySetup() {
  const { t } = useTranslation();
  return (
    <div className="space-y-2 text-sm [overflow-wrap:anywhere]">
      <p>{t("automationGuide.local")}</p>
      <dl className="grid gap-2 rounded-md bg-muted p-3 sm:grid-cols-[auto_1fr]">
        <dt>
          <code>PALSPROXY_BASE_URL</code>
        </dt>
        <dd>{origin}</dd>
        <dt>
          <code>PALSPROXY_API_KEY</code>
        </dt>
        <dd>{t("automationGuide.keyValue")}</dd>
      </dl>
      <p className="text-muted-foreground">{t("automationGuide.restart")}</p>
    </div>
  );
}

export function AutomationGuide({ createKey }: { createKey: () => void }) {
  const { t } = useTranslation();
  return (
    <Collapsible defaultOpen className="rounded-lg border px-5">
      <h2>
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            className="group h-auto! whitespace-normal! text-left min-h-13 w-full justify-between px-0! text-base font-semibold hover:bg-transparent"
          >
            {t("automationGuide.title")}
            {chevron}
          </Button>
        </CollapsibleTrigger>
      </h2>
      <CollapsibleContent className="divide-y border-t">
        {(["install", "configure", "verify"] as const).map((step, index) => {
          const heading = (
            <span className="flex min-w-0 items-center gap-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold tabular-nums">
                {index + 1}
              </span>
              <span className="grid min-w-0 gap-0.5">
                <span className="font-medium">
                  {t("automationGuide." + step)}
                </span>
                <span className="text-xs font-normal leading-5 text-muted-foreground sm:text-sm">
                  {t("automationGuide." + step + "Hint")}
                </span>
              </span>
            </span>
          );
          return (
            <PromptRow
              key={step}
              createKey={createKey}
              prompt={
                step === "configure"
                  ? undefined
                  : {
                      primary: step === "install",
                      label: t("automationGuide." + step + "Copy"),
                      text: t("automationGuide." + step + "Prompt", variables),
                    }
              }
            >
              {heading}
            </PromptRow>
          );
        })}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function AutomationTasks() {
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const selected =
    tasks.find(({ value }) => value === search.get("task"))?.value ??
    "subscriptions";
  return (
    <section className="rounded-lg border px-5 pt-4 pb-1">
      <h2>{t("automationTasks.title")}</h2>
      <Tabs
        className="mt-3 gap-0"
        value={selected}
        onValueChange={(value) => {
          const next = new URLSearchParams(search);
          next.set("task", value);
          setSearch(next, { replace: true });
        }}
      >
        <TabsList variant="line" aria-label={t("automationTasks.title")}>
          {tasks.map(({ value, Icon }) => (
            <TabsTrigger key={value} value={value}>
              <Icon aria-hidden="true" />
              {t("automationTasks." + value + ".title")}
            </TabsTrigger>
          ))}
        </TabsList>
        {tasks.map(({ value }) => (
          <TabsContent key={value} value={value} className="divide-y">
            {["inspect", "change"].map((action) => {
              const key = "automationTasks." + value + "." + action;
              return (
                <PromptRow
                  key={key}
                  prompt={{
                    label: t("automationTasks.copy"),
                    text:
                      t("automationTasks.prefix", variables) +
                      "\n" +
                      t(key + "Prompt"),
                  }}
                >
                  {t(key)}
                </PromptRow>
              );
            })}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}

export function AutomationDocs() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <BookOpen aria-hidden="true" />
        {t("automationGuide.docs")}
        <PanelRightOpen aria-hidden="true" />
      </Button>
      <Modal
        presentation="drawer"
        title={t("automationGuide.docs")}
        description={t("automationGuide.auth")}
        open={open}
        onOpenChange={setOpen}
      >
        <div className="space-y-4">
          <KeySetup />
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <a href="/api/v1/capabilities" target="_blank" rel="noreferrer">
                <ListChecks aria-hidden="true" />
                {t("automationGuide.capabilities")}
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href="/api/v1/openapi.json" target="_blank" rel="noreferrer">
                <FileJson aria-hidden="true" />
                OpenAPI
              </a>
            </Button>
          </div>
          <h3 className="border-t pt-4 text-sm font-medium">
            {t("automationGuide.manual")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t("automationGuide.manualHint")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <a href={skillPath} target="_blank" rel="noreferrer">
                <BookOpen aria-hidden="true" />
                SKILL.md
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href="/downloads/palsproxy-skill.tar.gz" download>
                <Download aria-hidden="true" />
                {t("automationGuide.download")}
              </a>
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
