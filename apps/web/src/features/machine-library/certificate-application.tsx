import { CertificateStep } from "./certificate-step";
import {CertificateRenewal} from "./certificate-renewal";
import { CertificateCancel } from "./certificate-cancel";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  certificateWorkflowResponseSchema,
  latestCertificateTaskSchema,
  dnsConnectionsSchema,
  type nodeDetailSchema,
  type certificateTaskSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
import { Button } from "../../components/ui/button";
import { StatusBadge } from "../../components/status-badge";
import { Badge } from "../../components/ui/badge";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
type Props = {
  summary?: boolean;
  machineId: string;
  node: z.infer<typeof nodeDetailSchema>["node"];
};
export function CertificateApplication(props: Props) {
  const {t}=useTranslation();
  const base = `/machines/${props.machineId}/nodes/${props.node.node_id}/certificate-tasks`;
  const latest = useCircleQuery(base, latestCertificateTaskSchema, "", (data) => props.node.site_dns?.certificate_automation && !data?.task ? 15000 : false);
  if (props.summary) {
    if (latest.isError || !latest.data) return <QueryView query={latest}>{null}</QueryView>;
    const task = latest.data.task;
    if (!task) {
      return <p>{t("machineSetup.pendingTask")}</p>;
    }
    return <WorkflowStatus {...props} base={base} task={task} />;
  }
  return (
    <div className="space-y-3 border-t pt-4">
      <QueryView query={latest}>
        {latest.data &&
          (latest.data.task ? (
            <WorkflowStatus {...props} base={base} task={latest.data.task} />
          ) : (
            props.node.site_dns ? <p className="text-sm text-muted-foreground">{t(props.node.site_dns.certificate_automation ? "siteDNS.certificateWaiting" : "siteDNS.certificateDisabled")}</p> : <ApplicationForm {...props} base={base} />
          ))}
      </QueryView>
    </div>
  );
}
const workflowTones = {
  active: "info",
  cancel_requested: "info",
  attention: "warning",
  failed: "error",
  completed: "success",
  cancelled: "secondary",
} as const;

function WorkflowStatus({
  base,
  task,
  ...props
}: Props & { base: string; task: z.infer<typeof certificateTaskSchema> }) {
  const { t } = useTranslation(),
    path = base + "/" + task.request_id + "/workflow";
  const query = useCircleQuery(
      path,
      certificateWorkflowResponseSchema,
      "",
      (data) =>
        data?.workflow &&
        ["active", "cancel_requested"].includes(data.workflow.state) &&
        !data.workflow.last_error
          ? props.summary ? 30000 : 5000
          : false,
    ),
    command = useCircleCommand(certificateWorkflowResponseSchema);
  const w = query.isError ? undefined : query.data?.workflow;
  const step = w && <CertificateStep workflow={w} base={base} production={task.environment === "production"} />;
  if (props.summary && w?.state === "completed") return null;
  if (props.summary && w?.state === "attention" && task.node_revision !== props.node.revision) {
    return <p>{t("machineSetup.changedTask")}</p>;
  }
  if (props.summary) return (
    <QueryView query={query}>
      {step}
      {w?.last_error && <p>{t("certificateWorkflow.errors." + w.last_error)}</p>}
    </QueryView>
  );
  return (
    <>
      <QueryView query={query}>
        {w ? (
          <section
            aria-label={t("certificateWorkflow.title")}
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{t("certificateWorkflow.environments." + task.environment)}</Badge>
              <h4 className="text-sm font-medium">
                {t("certificateWorkflow.title")}
              </h4>
              <StatusBadge tone={workflowTones[w.state]}>
                {t("certificateWorkflow.states." + w.state)}
              </StatusBadge>
            </div>
            {w.state === "active" ? step : <p className="text-sm text-muted-foreground">
              {w.state === "cancelled"
                ? t("certificateWorkflow.cancelledHint")
                : w.state==='completed'?t('certificateWorkflow.completedHint'):t("certificateWorkflow.stages." + w.stage)}
            </p>}
            {w.last_error && (
              <p className={w.state === "failed" ? "text-sm text-error" : "text-sm text-warning"} role="status">
                {t("certificateWorkflow.errors." + w.last_error)}
              </p>
            )}
            {(w.state === "attention" ||
              (w.state === "cancel_requested" && !!w.last_error)) && (
              <Button
                variant="recovery"
                disabled={
                  command.isPending ||
                  (w.state === "attention" && !task.authorization_current)
                }
                onClick={() =>
                  command.mutate({
                    path: path + "/resume",
                    revision: w.revision,
                  })
                }
              >
                {t("certificateWorkflow.resume")}
              </Button>
            )}
            {["active", "attention"].includes(w.state) &&
              w.stage !== "loading" && (
                <CertificateCancel path={path} revision={w.revision} />
              )}
            {w.state === "cancel_requested" && (
              <p className="text-sm text-muted-foreground">
                {t("certificateWorkflow.stoppingHint")}
              </p>
            )}
            <Feedback error={command.error} pending={command.isPending} />
          </section>
        ) : null}
      </QueryView>
      {query.data?.workflow && <CertificateRenewal machineId={props.machineId} nodeId={props.node.node_id} requestId={task.request_id} canEnable={w?.state==='completed'} canResume={w?.state==='cancelled'}/>}
      {!query.isError &&
        query.data &&
        (w?.state === "completed" ||
          w?.state === "cancelled" ||
          (!w && task.state === "cancelled")) && (
          <ApplicationForm {...props} base={base} />
        )}
    </>
  );
}
function ApplicationForm({ base, node }: Props & { base: string }) {
  const { t } = useTranslation(),
    [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button
          variant="outline"
          disabled={!!node.paused || !!node.archived_at}
        >
          {t(node.certificate_environment === "production" ? "certificateWorkflow.applyProduction" : "certificateWorkflow.apply")}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-4">
        {open && (
          <ApplicationFields
            base={base}
            node={node}
            onClose={() => setOpen(false)}
          />
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
function ApplicationFields({
  base,
  node,
  onClose,
}: {
  base: string;
  node: Props["node"];
  onClose: () => void;
}) {
  const { t } = useTranslation(),
    [cursor, setCursor] = useState(""),
    [selected, setSelected] = useState("");
  const query = useCircleQuery(
      "/dns-connections",
      dnsConnectionsSchema,
      cursor,
    ),
    command = useCircleCommand(certificateWorkflowResponseSchema);
  const request = useRef<{ signature: string; id: string } | null>(null);
  const choices =
    query.data?.items.filter(
      (c) =>
        c.status === "active" && node.settings.protocol !== "shadowsocks" && c.names.includes(node.settings.server_name ?? ""),
    ) ?? [];
  const connection = choices.find((c) => c.id === selected);
  async function submit() {
    if (!connection) return;
    const signature = JSON.stringify([
      connection.id,
      connection.revision,
      node.revision,
      node.certificate_environment,
    ]);
    if (request.current?.signature !== signature)
      request.current = { signature, id: crypto.randomUUID() };
    try {
      await command.mutateAsync({
        path: base + "/automatic",
        input: {
          request_id: request.current.id,
          node_revision: node.revision,
          connection_id: connection.id,
          connection_revision: connection.revision,
          environment: node.certificate_environment,
          deploy: true,
          renew_after_install: true,
        },
      });
      onClose();
    } catch {}
  }
  return (
    <div className="space-y-4 rounded-lg border bg-muted/30 p-4">
      <p className="text-sm">{t(node.certificate_environment === "production" ? "certificateWorkflow.productionWarning" : "certificateWorkflow.warning")}</p>
      <QueryView query={query}>
        <div className="space-y-2">
          <Label className="m-0!" htmlFor="certificate-dns-grant">
            {t("certificateWorkflow.connection")}
          </Label>
          <SelectField
            id="certificate-dns-grant"
            value={selected}
            disabled={command.isPending}
            onChange={(e) => setSelected(e.target.value)}
          >
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.zone_name}
              </option>
            ))}
          </SelectField>
          {!choices.length && (
            <p className="text-sm text-muted-foreground">
              {t("certificateWorkflow.noConnection")}
            </p>
          )}
        </div>
      </QueryView>
      <div className="flex flex-wrap gap-2">
        {query.data?.next_cursor && (
          <Button
            type="button"
            variant="ghost"
            disabled={command.isPending}
            onClick={() => {
              setSelected("");
              setCursor(query.data!.next_cursor!);
            }}
          >
            {t("certificateWorkflow.more")}
          </Button>
        )}
        {cursor && (
          <Button
            type="button"
            variant="ghost"
            disabled={command.isPending}
            onClick={() => {
              setSelected("");
              setCursor("");
            }}
          >
            {t("certificateWorkflow.first")}
          </Button>
        )}
      </div>
      <Feedback error={command.error} pending={command.isPending} />
      <div className="flex flex-wrap gap-2">
        <Button
          className="h-auto min-h-9 max-w-full whitespace-normal text-center"
          disabled={!connection || query.isError || command.isPending}
          onClick={() => void submit()}
        >
          {t("certificateWorkflow.confirm")}
        </Button>
        <Button
          variant="outline"
          disabled={command.isPending}
          onClick={onClose}
        >
          {t("siteSettings.cancel")}
        </Button>
      </div>
    </div>
  );
}
