import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  type Machine,
  machineDeleteImpactSchema,
  okSchema,
} from "@palsproxy/contracts";
import { useCircleCommand, useCircleQuery } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { bundledAgent } from "./install-command";

export function AgentCommand({ id, update }: { id: string; update?: "enable" | "migrate" }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState("");
  if (
    !bundledAgent ||
    !/^https:\/\/[a-zA-Z0-9.-]+(:[0-9]+)?$/.test(location.origin) ||
    !/^[a-f0-9-]{36}$/.test(id)
  )
    return null;
  const args = update ? `'${location.origin}' '${id}' enable-updates` : `uninstall '${id}'`;
  const command = `curl -fsS '${location.origin}/downloads/agent/install.sh' | bash -s -- ${args}`;
  return (
    <div className="mt-4 space-y-2 text-sm">
      <p>{t(update === "migrate" ? "agentLogs.migrateHint" : update ? "agentLogs.enableHint" : "machines.uninstallHint")}</p>
      <code className="block break-all rounded-md bg-muted p-3 select-all">
        {command}
      </code>
      <Button
        size="sm"
        variant="outline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(command);
            setStatus("copied");
          } catch {
            setStatus("copyFailed");
          }
        }}
      >
        {t(update === "migrate" ? "agentLogs.copyMigrate" : update ? "agentLogs.copyEnable" : "machines.copyUninstall")}
      </Button>
      <span role="status" className="ml-2">
        {status && t("machines." + status)}
      </span>
    </div>
  );
}
function DeleteDialog({
  machine,
  close,
  done,
}: {
  machine: Machine;
  close: () => void;
  done: () => void;
}) {
  const { t, i18n } = useTranslation(),
    format = new Intl.NumberFormat(i18n.language);
  const path = "/machines/" + machine.id;
  const query = useCircleQuery(
    path + "/delete-impact",
    machineDeleteImpactSchema,
  );
  const impact = query.data;
  const stale = impact && impact.machine_revision !== machine.revision;
  const [accepted, setAccepted] = useState("");
  const snapshot = JSON.stringify(impact);
  const mutation = useCircleCommand(okSchema);
  const busy = mutation.isPending;
  return (
    <Modal
      open
      title={t("machines.deleteTitle", { name: machine.name })}
      description={t("machines.deleteHint")}
      onOpenChange={(open) => !open && !busy && close()}
    >
      {impact && (
        <div className="space-y-3 text-sm">
          <p>
            {t("machines.deleteImpact", {
              nodes: format.format(impact.nodes),
              subs: format.format(impact.subscriptions),
              dns: format.format(impact.dns_nodes),
            })}
          </p>
          {stale ? (
            <p role="alert">{t("machines.previewChanged")}</p>
          ) : impact.dns_pending ? (
            <p role="alert">{t("machines.dnsPending")}</p>
          ) : (
            (impact.nodes > 0 || impact.subscriptions > 0) && (
              <label className="flex! items-start gap-2">
                <Checkbox
                  checked={accepted === snapshot}
                  onCheckedChange={(value) =>
                    setAccepted(value === true ? snapshot : "")
                  }
                />
                <span>{t("machines.deleteAck")}</span>
              </label>
            )
          )}
        </div>
      )}
      <AgentCommand id={machine.id} />
      <Feedback
        error={query.error || mutation.error}
        pending={busy || query.isFetching}
      />
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={close}>
          {t("machines.cancel")}
        </Button>
        <Button
          variant="destructive"
          disabled={
            busy ||
            query.isFetching ||
            query.isError ||
            !impact ||
            impact.dns_pending ||
            stale ||
            ((impact.nodes > 0 || impact.subscriptions > 0) &&
              accepted !== snapshot)
          }
          onClick={() =>
            mutation.mutate(
              {
                path: path + "/delete",
                revision: machine.revision,
                input: { impact, confirm: true },
              },
              { onSuccess: done },
            )
          }
        >
          {t("machines.deleteConfirm")}
        </Button>
      </div>
    </Modal>
  );
}
export function MachineLifecycle({
  machine,
  done,
  pair,
  children,
}: {
  children: ReactNode;
  machine: Machine;
  done: () => void;
  pair: () => void;
}) {
  const { t } = useTranslation(),
    [dialog, setDialog] = useState("");
  const mutation = useCircleCommand(okSchema);
  const close = () => setDialog("");
  return (
    <div className="mt-4">
      <div className="space-y-4">
        {machine.enrollment_state !== "pending" && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 basis-80 text-sm text-muted-foreground">
              {t("machines.resetHint")}
            </p>
            <Button variant="outline" onClick={() => setDialog("reset")}>
              {t("machines.reset")}
            </Button>
          </div>
        )}
        {children}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <p className="min-w-0 flex-1 basis-80 text-sm text-muted-foreground">
            {t("machines.deleteHint")}
          </p>
          <Button variant="destructive" onClick={() => setDialog("delete")}>
            {t("machines.deleteServer")}
          </Button>
        </div>
      </div>
      <AgentCommand id={machine.id} />
      {dialog === "delete" && (
        <DeleteDialog machine={machine} close={close} done={done} />
      )}
      {dialog === "reset" && (
        <Modal
          open
          title={t("machines.resetTitle", { name: machine.name })}
          description={t("machines.resetHint")}
          onOpenChange={(open) => !open && !mutation.isPending && close()}
        >
          <Feedback error={mutation.error} pending={mutation.isPending} />
          <div className="mt-4 flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={mutation.isPending}
              onClick={close}
            >
              {t("machines.cancel")}
            </Button>
            <Button
              disabled={mutation.isPending}
              onClick={() =>
                mutation.mutate(
                  {
                    path: "/machines/" + machine.id + "/reset-pairing",
                    revision: machine.revision,
                  },
                  {
                    onSuccess: () => {
                      close();
                      pair();
                    },
                  },
                )
              }
            >
              {t("machines.resetConfirm")}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
