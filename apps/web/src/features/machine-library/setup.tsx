import { bundledAgent } from "./install-command";
import { ChevronDown, KeyRound, Terminal } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Machine } from "@palsproxy/contracts";
import {
  SetupStateBadge,
  ConnectionBadge,
  type Notice,
} from "./setup-state-badge";
import { Button } from "../../components/ui/button";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { PairMachine } from "./pair";
import { machineSetupState, managedSetupConfig } from "./setup-model";

export function MachineSetup({
  notice,
  machine,
  onIssued,
  now,
  expanded = false,
}: {
  notice?: Notice;
  machine: Machine;
  onIssued: (expires: number) => void;
  now: number;
  expanded?: boolean;
}) {
  const { t } = useTranslation(),
    [pairing, setPairing] = useState(false);
  const quick = bundledAgent && location.protocol === "https:";
  const state = machineSetupState(machine, now);
  const compact = machine.enrollment_state === "paired" && !expanded;
  return (
    <section
      className="panel min-w-0 flex flex-col gap-4"
      aria-label={t("machineSetup.title")}
    >
      {!compact && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2>{t("machineSetup.title")}</h2>
            {notice ? (
              <ConnectionBadge state={notice} />
            ) : (
              <SetupStateBadge state={state} />
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {notice
              ? t("heartbeat.hint")
              : t(
                  state === "pending"
                    ? quick
                      ? "machines.quickHint"
                      : "machineSetup.pendingHint"
                    : state === "reported"
                      ? "machineSetup.hint"
                      : "machineAttention.reasons." + state,
                )}
          </p>
        </>
      )}
      {pairing && (
        <PairMachine
          onIssued={onIssued}
          machine={machine}
          close={() => setPairing(false)}
        />
      )}
      {state === "revoked" ? (
        <Link
          className="underline"
          to={"/machines/" + machine.id + "?tab=settings"}
        >
          {t("machines.reset")}
        </Link>
      ) : (
        <Collapsible
          defaultOpen={expanded}
          className="min-w-0 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center gap-3">
            {machine.enrollment_state === "pending" && (
              <Button onClick={() => setPairing(true)}>
                <KeyRound aria-hidden />
                {t("machines.pair")}
              </Button>
            )}
            {compact && (
              <>
                <h2>{t("monitorView.runtime")}</h2>
                <div className="mr-auto">
                  {notice ? (
                    <ConnectionBadge state={notice} />
                  ) : (
                    <SetupStateBadge state={state} />
                  )}
                </div>
              </>
            )}
            <CollapsibleTrigger asChild>
              <Button variant={compact ? "ghost" : "outline"} className="group">
                <Terminal aria-hidden className="text-info" />
                {t("machineSetup.guide")}
                <ChevronDown
                  aria-hidden
                  className="size-3.5 group-data-[state=open]:rotate-180"
                />
              </Button>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent className="min-w-0 flex flex-col gap-5">
            {quick ? (
              machine.enrollment_state === "pending" ? (
                <ol className="list-decimal space-y-3 pl-5 text-sm">
                  <li>{t("machines.quickGuide")}</li>
                  <li>{t("machines.quickRun")}</li>
                  <li>{t("machines.quickVerify")}</li>
                </ol>
              ) : machine.enrollment_state === "paired" ? (
                <p className="text-sm break-words">
                  {t("machines.quickStatus")}
                  <code className="mt-2 block break-all">{`systemctl status palsproxy-agent-${machine.id}.service`}</code>
                </p>
              ) : null
            ) : (
              <ol className="min-w-0 flex list-decimal flex-col gap-5 pl-5">
                <li>
                  <div className="min-w-0 flex flex-col gap-2">
                    <h3>{t("machineSetup.install")}</h3>
                    <p className="text-sm text-muted-foreground">
                      {t("machineSetup.installHint")}
                    </p>
                    <pre className="max-w-full overflow-x-auto rounded-md bg-muted p-3 text-xs">
                      <code>
                        {
                          "go build -o palsproxy-agent ./cmd/palsproxy-agent\n./palsproxy-agent version"
                        }
                      </code>
                    </pre>
                  </div>
                </li>
                <li>
                  <div className="min-w-0 flex flex-col gap-2">
                    <h3>{t("machineSetup.pair")}</h3>
                    <p className="text-sm text-muted-foreground">
                      {t("machineSetup.pairHint")}
                    </p>
                    <pre className="max-w-full overflow-x-auto rounded-md bg-muted p-3 text-xs">
                      <code>
                        {"install -d -m 0700 /var/lib/palsproxy/{identity,usage,certificates}\nexport PALSPROXY_PANEL_ORIGIN=\'" +
                          location.origin +
                          "\'\nread -r -s -p 'Pairing token: ' PALSPROXY_ENROLLMENT_TOKEN; echo\nexport PALSPROXY_ENROLLMENT_TOKEN\n./palsproxy-agent enroll --identity-dir /var/lib/palsproxy/identity\nunset PALSPROXY_ENROLLMENT_TOKEN"}
                      </code>
                    </pre>
                  </div>
                </li>
                <li>
                  <div className="min-w-0 flex flex-col gap-2">
                    <h3>{t("machineSetup.configure")}</h3>
                    <p className="text-sm text-muted-foreground">
                      {t("machineSetup.configHint")}
                    </p>
                    <pre className="max-w-full overflow-x-auto rounded-md bg-muted p-3 text-xs">
                      <code>
                        {JSON.stringify(
                          managedSetupConfig(machine.id),
                          null,
                          2,
                        )}
                      </code>
                    </pre>
                    <p className="text-sm text-muted-foreground">
                      {t("machineSetup.certHint")}
                    </p>
                    <Button asChild variant="outline" className="self-start">
                      <Link to={`/machines/${machine.id}?tab=nodes`}>
                        {t("machineSetup.nodes")}
                      </Link>
                    </Button>
                  </div>
                </li>
                <li>
                  <div className="min-w-0 flex flex-col gap-2">
                    <h3>{t("machineSetup.start")}</h3>
                    <pre className="max-w-full overflow-x-auto rounded-md bg-muted p-3 text-xs">
                      <code>
                        {
                          "chmod 0600 /var/lib/palsproxy/managed.json\n./palsproxy-agent managed --config /var/lib/palsproxy/managed.json"
                        }
                      </code>
                    </pre>
                    <p className="text-sm text-muted-foreground">
                      {t("machineSetup.startHint")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t("machineSetup.localHint")}
                    </p>
                  </div>
                </li>
              </ol>
            )}
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
}
